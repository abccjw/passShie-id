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
 * fileIO.js — 跨平台文本文件读写（v10 重写）。
 *
 * ## 背景：为什么 v1–v9 的导入全部失败
 *
 * 历史方案反复失败有两层互相独立的根因：
 *
 *  1. **5+ Runtime JS→Java 桥层对「字节」不可靠**
 *     - `InputStream.read(byte[])`：Java 写入的是桥层拷贝的临时数组，不写回 JS Proxy → 读出全 0
 *     - `InputStream.read()` 单字节 int：0x80–0xBF 区间被桥层替换 → UTF-8 多字节序列碎成 U+FFFD
 *     - `InputStreamReader` / `BufferedReader.readLine()`：返回含 CJK 的 String 时字符损坏
 *     - `java.nio.file.Files.copy`：在 Android 上被 stub 化，恒返回 0
 *
 *  2. **Android 10+ Scoped Storage（用户设备为 Android 15）**
 *     - targetSdkVersion ≥ 29 时，`plus.io.FileReader.readAsDataURL('/storage/.../x.txt')` 报 code=15
 *     - `plus.io.resolveLocalFileSystemURL(content://…)` 在该设备上直接「路径不存在」
 *
 * ## v10 的解法：让字节永远不穿过桥层
 *
 * 核心洞见 —— 桥层唯一稳定可靠的数据通道是 **Java→JS 方向的 ASCII 字符串返回值**
 * （导出链路里 `uri.toString()` 一直工作正常即为佐证）。
 * 所以：把「读字节 + Base64 编码」整段压进 Java 内部完成，JS 端全程只持有对象引用，
 * 最终只接收一个纯 ASCII 的 Base64 字符串，再在 JS 里 atob + TextDecoder 还原。
 *
 *   SAF(ACTION_OPEN_DOCUMENT) → content:// URI（用户主动授权，绕开 Scoped Storage）
 *     → ContentResolver.openInputStream(uri)          [Java 对象]
 *     → android.util.Base64OutputStream(baos, NO_WRAP) [Java 对象]
 *     → android.os.FileUtils.copy(in, out)             [纯 Java 内部，零 byte[] 过桥]
 *     → ByteArrayOutputStream.toString()               [纯 ASCII String → JS]
 *     → atob + TextDecoder('utf-8')                    [JS 内部还原]
 *
 * 并用 SAF 报告的文件 size 对解码后的字节数做**强校验**：不一致即判定该策略失败并回退，
 * 绝不把可能损坏的数据交给上层。
 *
 * 回退链：FileUtils.copy(API29+) → InputStream.transferTo(API33+) → Scanner 直读文本。
 * 全部失败时，上层还有「粘贴文本导入」兜底通道（完全不碰原生 IO）。
 */

import { vault } from '@/services/appVault.js'
import { getErrMsg } from '@/utils/error.js'
import { dbg } from './debug.js'

/** android.util.Base64.NO_WRAP —— 不插入换行，输出单行纯 ASCII。 */
const BASE64_NO_WRAP = 2

/* ========================================================================== *
 *                                  导出（写）                                 *
 * ========================================================================== */

/**
 * 导出文本为文件。
 * - H5：Blob + <a download> 触发浏览器下载
 * - App：调起系统「另存为」(SAF)，用户自选目录，全程无需存储权限
 * @param {string} fileName 文件名（含扩展名）
 * @param {string} text 文本内容
 * @returns {Promise<{path:string}>}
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
  return saveTextFileViaSAF(fileName, text)
  // #endif

  // #ifndef H5 || APP-PLUS
  return Promise.reject(new Error('当前平台不支持文件导出，请使用 App 或浏览器'))
  // #endif
}

/**
 * 通过 Android SAF（系统「新建文档 / 另存为」对话框）保存文本文件。
 * 写入链路：JS TextEncoder → UTF-8 字节 → Java byte[] → OutputStream.write。
 * 注意：绝不能用 `OutputStreamWriter.write(JS String)`——桥层会把 UTF-16 字符串错编成
 * Latin-1 / 半截文本，导致导出的文件无法被 JSON.parse 解析（这是 v0 时代的老 bug）。
 * @param {string} fileName 默认文件名（用户可在对话框中修改）
 * @param {string} text 文本内容
 * @param {string} [mimeType='text/plain'] 用 text/plain 可避免系统强制改扩展名
 * @returns {Promise<{path:string}>} path 为用户选定位置的 content URI
 */
export function saveTextFileViaSAF(fileName, text, mimeType = 'text/plain') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', '[导出] 开始 fileName=', fileName, 'textLen=', text ? text.length : 0)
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
        if (requestCode !== REQUEST_CODE) {
          if (typeof prev === 'function') prev(requestCode, resultCode, data)
          return
        }
        main.onActivityResult = prev || null
        setSuppressLock(false)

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

          const bytes = new TextEncoder().encode(text)
          const byteArr = createJavaByteArray(bytes.length)
          for (let i = 0; i < bytes.length; i++) byteArr[i] = bytes[i]
          os.write(byteArr)
          os.flush()
          os.close()

          dbg('fileIO', '[导出] 完成 bytesLen=', bytes.length)
          let shown = fileName
          try {
            shown = uri.toString ? uri.toString() : fileName
          } catch (e) {
            shown = fileName
          }
          resolve({ path: shown })
        } catch (e) {
          reject(new Error('写入文件失败：' + getErrMsg(e)))
        }
      }
      // 系统保存对话框是独立 Activity，App 会进入后台。
      // 抑制后台自动锁定，避免返回时保险库已清空。
      setSuppressLock(true)
      main.startActivityForResult(intent, REQUEST_CODE)
    } catch (e) {
      setSuppressLock(false)
      reject(new Error('无法打开保存对话框：' + getErrMsg(e)))
    }
  })
  // #endif

  // #ifndef APP-PLUS
  return Promise.reject(new Error('当前平台不支持系统另存为'))
  // #endif
}

/* ========================================================================== *
 *                                  导入（读）                                 *
 * ========================================================================== */

/**
 * 选择并读取一个文本文件。
 * @returns {Promise<{name:string, content:string, size:number, via:string}>}
 *   via 标识实际生效的读取策略，便于真机排障。
 */
export function importTextFile() {
  // #ifdef H5
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.txt,.json,.enc,application/json,text/plain'
    input.style.display = 'none'
    input.onchange = () => {
      const file = input.files && input.files[0]
      if (!file) return reject(new Error('未选择文件'))
      const reader = new FileReader()
      reader.onload = () =>
        resolve({ name: file.name, content: String(reader.result || ''), size: file.size, via: 'h5-filereader' })
      reader.onerror = () => reject(new Error('读取文件失败'))
      reader.readAsText(file, 'UTF-8')
    }
    document.body.appendChild(input)
    input.click()
    document.body.removeChild(input)
  })
  // #endif

  // #ifdef APP-PLUS
  return readTextFileViaSAF()
  // #endif

  // #ifndef H5 || APP-PLUS
  return Promise.reject(new Error('当前平台不支持文件导入，请改用「粘贴文本导入」'))
  // #endif
}

// #ifdef APP-PLUS

/**
 * v10：SAF 选文件 + Java 内部 Base64 编码读取。
 * @param {string} [mimeType='text/*'] SAF 过滤类型
 * @returns {Promise<{name:string, content:string, size:number, via:string}>}
 */
function readTextFileViaSAF(mimeType = '*/*') {
  return new Promise((resolve, reject) => {
    dbg('fileIO', '[导入] v10 开始')
    if (plus.os.name !== 'Android') {
      return reject(new Error('系统文件选择当前仅支持 Android，请改用「粘贴文本导入」'))
    }

    let settled = false
    const done = (fn) => {
      if (settled) return
      settled = true
      try {
        fn()
      } catch (e) {
        /* noop */
      }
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
        setSuppressLock(false)

        if (resultCode !== -1 || !data) {
          return done(() => reject(new Error('已取消选择')))
        }

        try {
          plus.android.importClass(data)
          const uri = data.getData()
          const resolver = main.getContentResolver()
          plus.android.importClass(resolver)

          const meta = queryUriMeta(resolver, uri)
          dbg('fileIO', '[导入] SAF 返回 name=', meta.name, 'size=', meta.size)

          const result = readViaStrategies(resolver, uri, meta.size)
          if (!result) {
            return done(() =>
              reject(
                new Error(
                  '无法读取该文件：本机系统运行时对文件读取接口支持不完整。' +
                    '请改用「粘贴文本导入」——用文件管理器打开导出的 .txt，全选复制，回到本页粘贴即可。'
                )
              )
            )
          }

          dbg('fileIO', '[导入] 成功 via=', result.via, 'chars=', result.content.length)
          done(() =>
            resolve({
              name: meta.name || 'unknown.txt',
              content: result.content,
              size: result.byteLength,
              via: result.via,
            })
          )
        } catch (e) {
          done(() => reject(new Error('读取文件失败：' + getErrMsg(e))))
        }
      }

      setSuppressLock(true)
      main.startActivityForResult(intent, REQUEST_CODE)
    } catch (e) {
      setSuppressLock(false)
      done(() => reject(new Error('无法打开文件选择器：' + getErrMsg(e))))
    }
  })
}

/** 读取 SAF 返回 URI 的显示名与大小（失败不致命，size=0 表示未知）。 */
function queryUriMeta(resolver, uri) {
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
  } catch (e) {
    dbg('fileIO', '[导入] 查询元信息失败（不致命）:', getErrMsg(e))
  }
  return { name, size: Number(size) || 0 }
}

/**
 * 依次尝试各读取策略，返回第一个通过完整性校验的结果。
 * 每个策略都重新打开 InputStream（前一个策略可能已消费部分字节）。
 * @returns {{content:string, byteLength:number, via:string}|null}
 */
function readViaStrategies(resolver, uri, declaredSize) {
  const strategies = [
    { name: 'FileUtils.copy', fn: readAsBase64WithFileUtils },
    { name: 'InputStream.transferTo', fn: readAsBase64WithTransferTo },
    { name: 'Scanner', fn: readWithScanner },
  ]

  for (const s of strategies) {
    let input = null
    try {
      input = resolver.openInputStream(uri)
      if (!input) {
        dbg('fileIO', '[导入] 策略', s.name, '跳过：openInputStream 返回空')
        continue
      }
      plus.android.importClass(input)

      const out = s.fn(input)
      if (!out || !out.content) {
        dbg('fileIO', '[导入] 策略', s.name, '失败：结果为空')
        continue
      }

      // 完整性校验 1：字节数必须与 SAF 报告的文件大小一致
      if (declaredSize > 0 && out.byteLength !== declaredSize) {
        dbg('fileIO', '[导入] 策略', s.name, '字节数不符 got=', out.byteLength, 'want=', declaredSize)
        continue
      }
      // 完整性校验 2：不得含 U+FFFD（桥层字符损坏的典型特征）
      const bad = (out.content.match(/\uFFFD/g) || []).length
      if (bad > 0) {
        dbg('fileIO', '[导入] 策略', s.name, '内容含', bad, '个替换字符，判定损坏')
        continue
      }

      return { content: normalizeText(out.content), byteLength: out.byteLength, via: s.name }
    } catch (e) {
      dbg('fileIO', '[导入] 策略', s.name, '抛错:', getErrMsg(e))
    } finally {
      try {
        if (input) input.close()
      } catch (e) {
        /* noop */
      }
    }
  }
  return null
}

/**
 * 策略 A（首选）：android.os.FileUtils.copy —— API 29+，纯 Java 内部拷贝。
 * 字节从 InputStream 流入 Base64OutputStream，全程不经过 JS 桥层。
 */
function readAsBase64WithFileUtils(input) {
  const FileUtils = plus.android.importClass('android.os.FileUtils')
  const { baos, b64os } = newBase64Sink()
  const copied = FileUtils.copy(input, b64os)
  b64os.close()
  dbg('fileIO', '[导入] FileUtils.copy 拷贝字节数=', copied)
  return decodeBase64Sink(baos)
}

/**
 * 策略 B：InputStream.transferTo(OutputStream) —— Java 9 API，Android 13(API 33)+。
 * 与策略 A 等价，只是换一个 JDK 层的拷贝实现，覆盖 FileUtils 不可用的运行时。
 */
function readAsBase64WithTransferTo(input) {
  const { baos, b64os } = newBase64Sink()
  const copied = input.transferTo(b64os)
  b64os.close()
  dbg('fileIO', '[导入] transferTo 拷贝字节数=', copied)
  return decodeBase64Sink(baos)
}

/**
 * 策略 C（兜底）：java.util.Scanner 直接把整个流读成 String。
 * 优点是链路极短；缺点是 String 含 CJK 时可能被桥层损坏，
 * 因此上层会用 U+FFFD 检测 + 字节数校验把关。
 */
function readWithScanner(input) {
  const Scanner = plus.android.importClass('java.util.Scanner')
  const sc = new Scanner(input, 'UTF-8')
  plus.android.importClass(sc)
  sc.useDelimiter('\\A')
  const text = sc.hasNext() ? sc.next() : ''
  try {
    sc.close()
  } catch (e) {
    /* noop */
  }
  const str = String(text || '')
  return { content: str, byteLength: new TextEncoder().encode(str).length }
}

/** 创建 ByteArrayOutputStream ← Base64OutputStream 的 Java 侧管道。 */
function newBase64Sink() {
  const ByteArrayOutputStream = plus.android.importClass('java.io.ByteArrayOutputStream')
  const Base64OutputStream = plus.android.importClass('android.util.Base64OutputStream')
  const baos = new ByteArrayOutputStream()
  plus.android.importClass(baos)
  // Base64OutputStream 默认为「编码」模式；必须 close() 才会写出尾部 padding
  const b64os = new Base64OutputStream(baos, BASE64_NO_WRAP)
  plus.android.importClass(b64os)
  return { baos, b64os }
}

/** 取出 Base64 ASCII 字符串并在 JS 侧还原为 UTF-8 文本。 */
function decodeBase64Sink(baos) {
  // Android 平台默认字符集恒为 UTF-8，而 Base64 输出是纯 ASCII 子集，无参 toString 绝对安全
  const b64 = String(baos.toString() || '').replace(/\s/g, '')
  try {
    baos.close()
  } catch (e) {
    /* noop */
  }
  if (!b64) return null
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return { content: new TextDecoder('utf-8').decode(bytes), byteLength: bytes.length }
}

/**
 * 兼容不同 5+ Runtime 创建 Java byte[]。
 * 优先 plus.android.newArray('byte', n)，否则退回 java.lang.reflect.Array + Class.forName('[B')。
 */
function createJavaByteArray(size) {
  if (plus.android && typeof plus.android.newArray === 'function') {
    try {
      return plus.android.newArray('byte', size)
    } catch (e) {
      /* 继续回退 */
    }
  }
  try {
    const ArrayClass = plus.android.importClass('java.lang.reflect.Array')
    const ClassClass = plus.android.importClass('java.lang.Class')
    const byteArrayClass = ClassClass.forName('[B')
    const ByteType = byteArrayClass.getComponentType()
    return ArrayClass.newInstance(ByteType, size)
  } catch (e) {
    throw new Error('创建写入缓冲区失败：' + getErrMsg(e))
  }
}

/** 统一开关后台自动锁定抑制（系统对话框会让 App 短暂进入后台）。 */
function setSuppressLock(on) {
  try {
    if (vault && typeof vault.setSuppressBackgroundLock === 'function') {
      vault.setSuppressBackgroundLock(!!on)
    }
  } catch (e) {
    /* noop */
  }
}

// #endif

/* ========================================================================== *
 *                            兜底通道：剪贴板 / 粘贴                           *
 * ========================================================================== */

/**
 * 读取剪贴板文本——完全不触碰原生文件 IO，任何平台都可用。
 * 作为文件导入不可用时的保底通道。
 * @returns {Promise<string>}
 */
export function readClipboardText() {
  return new Promise((resolve, reject) => {
    uni.getClipboardData({
      success: (res) => resolve(normalizeText(String(res && res.data ? res.data : ''))),
      fail: (e) => reject(new Error('读取剪贴板失败：' + getErrMsg(e))),
    })
  })
}

/**
 * 写入剪贴板文本。
 * @param {string} text
 * @returns {Promise<void>}
 */
export function writeClipboardText(text) {
  return new Promise((resolve, reject) => {
    uni.setClipboardData({
      data: String(text || ''),
      success: () => resolve(),
      fail: (e) => reject(new Error('写入剪贴板失败：' + getErrMsg(e))),
    })
  })
}

/** 去除首尾空白与 UTF-8 BOM。 */
export function normalizeText(raw) {
  let s = String(raw == null ? '' : raw)
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1)
  return s.trim()
}
