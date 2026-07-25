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
    // 关键（v8 终极方案）：把"读取字节"与"读取文本"两步完全锁在 Java 内部。
    // v1-v7 反复失败的根本原因：5+ Runtime 桥层对所有 byte[] 引用类型参数都用默认全 0 临时数组
    // 替代，对 0x80-0xBF 范围的 int 参数替换成 0xEFBFBD（27 个 U+FFFD）。具体血泪：
    //   v1 - input.read(byte[]) 循环：Java 写入临时 byte[]，JS Proxy 永远全 0
    //   v2 - input.read() 单字节 int：值类型本身能过桥，但 0x80-0xBF 高字节被桥层替换成 0xEFBFBD
    //   v3 - InputStreamReader：直接读 content:// 仍出 27 个 U+FFFD
    //   v4 - 反射 newInstance 的 Java 内部 byte[]：参数传给 Java 时仍被桥层代理为全 0 临时数组
    //   v5 - document.createElement：uni-app App 端 vue 页面 document 是 undefined
    //   v6 - uni.chooseFile：用户这台 5+ Runtime 没这个 API
    //   v7 - Channels.newChannel(input).transferTo：ReadableByteChannel 接口根本没这方法
    //
    // 这次的核心洞见：**byte[] 数据要么完全在 Java 内部走完，要么完全在 JS 标准库走完，5+ 桥层
    // 一字节都不接触**。具体两条路：
    //   路 A（拷贝 content:// → 本地临时文件）：优先用 java.nio.file.Files.copy(InputStream, Path, REPLACE_EXISTING)
    //     静态方法。参数全是 Object 引用（InputStream、Path、CopyOption enum），vararg 在 5+ 桥层
    //     被自动包装成 Object[]{REPLACE_EXISTING}。**内部 byte[] 在 Java 内部 new，5+ 桥层完全
    //     不接触字节**。失败回退到 NIO ByteBuffer：Channel.read(ByteBuffer)/write(ByteBuffer) 的
    //     ByteBuffer 是 Object 引用，桥层不代理内部 byte[]。
    //   路 B（读临时文件 → 字符串）：用 FileInputStream + ByteBuffer + ByteArrayOutputStream 全程
    //     在 Java 内部搬运字节，**最后用 baos.toString('UTF-8') 把 Java 内部 String 一次返回给 JS**。
    //     5+ Runtime 桥层对 Java String → JS String 的传输是单向的 String 通道，完全稳定。
    //   路 C（字符串 → base64）：用纯 JS 标准库 TextEncoder + btoa，**不经 5+ 桥层**。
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
      let finished = false
      const finish = (fn) => { if (finished) return; finished = true; try { fn() } catch (e) { /* noop */ } }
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
                  writeTempAndRead({ docsDir: fallbackDir })
                } else {
                  const File2 = plus.android.importClass('java.io.File')
                  const docsDir = new File2(docsPath)
                  if (!docsDir.exists()) docsDir.mkdirs()
                  writeTempAndRead({ docsDir: docsDir })
                }
              } catch (e) {
                finish(() => reject(new Error('获取 _doc 路径失败：' + (e && e.message ? e.message : e))))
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
                writeTempAndRead({ docsDir: fallbackDir })
              } catch (e) {
                finish(() => reject(new Error('无法访问文件系统：' + ((fsErr && fsErr.message) || (e && e.message ? e.message : e)))))
              }
            }
          )

          function writeTempAndRead({ docsDir }) {
            const File = plus.android.importClass('java.io.File')
            const safeName = (name || 'pm-import-' + Date.now() + '.txt').replace(/[\\/:*?"<>|]/g, '_')
            const javaFileName = 'pm-import-' + Date.now() + '-' + safeName
            const outFile = new File(docsDir, javaFileName)

            // ===== 第 1 步：把 content:// 拷到本地临时文件 =====
            // 字节搬运完全在 Java 内部完成，5+ Runtime 桥层不接触 byte[]。
            let input = null
            try {
              input = resolver.openInputStream(uri)
              plus.android.importClass(input)
            } catch (e) {
              finish(() => reject(new Error('打开源文件失败：' + (e && e.message ? e.message : e))))
              return
            }

            let total = 0
            // 方案 A：java.nio.file.Files.copy(InputStream, Path, CopyOption...) 静态方法
            // 3 个参数全是 Object 引用：InputStream（content 流）、Path（目标路径）、CopyOption enum。
            // vararg (REPLACE_EXISTING) 在 5+ Runtime 桥层被自动包装成 Object[]{REPLACE_EXISTING}。
            // **Files.copy 内部 byte[8192] 在 Java 内部 new，整个循环不走 5+ 桥层**。
            try {
              const Files = plus.android.importClass('java.nio.file.Files')
              const Paths = plus.android.importClass('java.nio.file.Paths')
              const StandardCopyOption = plus.android.importClass('java.nio.file.StandardCopyOption')
              const targetPath = Paths.get(outFile.getAbsolutePath())
              const copied = Files.copy(input, targetPath, StandardCopyOption.REPLACE_EXISTING)
              if (typeof copied === 'number') total = copied
              else if (copied && typeof copied.longValue === 'function') total = copied.longValue()
              else total = Number(copied) || 0
              dbg('fileIO', 'pickFileViaSAF Files.copy 完成 total=', total, 'expectedSize=', size, 'path=', outFile.getAbsolutePath())
            } catch (eA) {
              // 方案 B：NIO ByteBuffer + Channel.read(ByteBuffer)/write(ByteBuffer)
              // ByteBuffer 是 Object 引用，5+ Runtime 桥层不代理内部 byte[]。
              dbg('fileIO', 'pickFileViaSAF Files.copy 失败，回退 ByteBuffer:', (eA && eA.message ? eA.message : eA))
              try { input.close() } catch (err) {}
              try { outFile.delete() } catch (err) {}
              try {
                input = resolver.openInputStream(uri)
                const FileOutputStream = plus.android.importClass('java.io.FileOutputStream')
                const output = new FileOutputStream(outFile)
                const ByteBuffer = plus.android.importClass('java.nio.ByteBuffer')
                const Channels = plus.android.importClass('java.nio.channels.Channels')
                const inputChannel = Channels.newChannel(input)
                const outputChannel = output.getChannel()  // FileChannel implements WritableByteChannel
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
                finish(() => reject(new Error('复制文件失败 (Files.copy: ' + (eA && eA.message ? eA.message : eA) + ') (ByteBuffer: ' + (eB && eB.message ? eB.message : eB) + ')')))
                return
              }
            }

            try { input.close() } catch (e) { /* noop */ }

            if (size > 0 && total === 0) {
              dbg('fileIO', 'pickFileViaSAF WARNING: 拷贝得到 0 字节，期望 size=', size)
              try { outFile.delete() } catch (e) {}
              finish(() => reject(new Error('拷贝得到 0 字节，但期望 size=' + size + '。SAF provider 可能不支持')))
              return
            }

            // ===== 第 2 步：读临时文件 -> UTF-8 字符串 =====
            // FileInputStream + ByteBuffer + ByteArrayOutputStream 全程在 Java 内部搬运字节，
            // 最后用 baos.toString('UTF-8') 一次返回 String 给 JS。
            // 5+ Runtime 桥层对 Java String → JS String 的传输是单向的 String 通道，完全稳定。
            let text = ''
            try {
              const FileInputStream = plus.android.importClass('java.io.FileInputStream')
              const ByteArrayOutputStream = plus.android.importClass('java.io.ByteArrayOutputStream')
              const ByteBuffer = plus.android.importClass('java.nio.ByteBuffer')
              const Channels = plus.android.importClass('java.nio.channels.Channels')

              const fis = new FileInputStream(outFile)
              const baos = new ByteArrayOutputStream()
              const inputChannel = Channels.newChannel(fis)
              const baosChannel = Channels.newChannel(baos)
              const CHUNK = 64 * 1024
              const buf = ByteBuffer.allocate(CHUNK)
              let read
              while ((read = inputChannel.read(buf)) !== -1) {
                buf.flip()
                baosChannel.write(buf)
                buf.clear()
              }
              inputChannel.close()
              baosChannel.close()
              fis.close()
              // 关键：baos.toString('UTF-8') 内部按 UTF-8 解码字节，返回 Java String。
              // 5+ Runtime 桥层做 Java String → JS String 的单向传输，内容完整。
              text = baos.toString('UTF-8')
              dbg('fileIO', 'pickFileViaSAF 读临时文件完成 text.length=', text.length, 'expectedSize=', size, 'ffdCount=', (text.match(/\uFFFD/g) || []).length)
            } catch (eC) {
              try { outFile.delete() } catch (e) {}
              finish(() => reject(new Error('读取临时文件失败：' + (eC && eC.message ? eC.message : eC))))
              return
            }

            // ===== 第 3 步：清理临时文件 =====
            try { outFile.delete() } catch (e) { /* noop */ }

            // ===== 第 4 步：JS 端把 UTF-8 字符串转 base64 =====
            // 用 TextEncoder + btoa，纯 JS 标准库，完全不经 5+ Runtime 桥层。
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

            dbg('fileIO', 'pickFileViaSAF 成功 name=', name, 'size=', size, 'textLen=', text.length, 'base64Len=', base64.length)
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
      // 选择文件期间 App 进入后台（系统文件选择器是独立 Activity），抑制后台自动锁定
      vault.setSuppressBackgroundLock(true)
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
