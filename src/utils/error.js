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
 * error.js — 统一错误信息提取
 *  - 兼容 HTML5+/DOM 异常（含 e.target.error.message 形式，如 FileReader/plus.io 失败）。
 *  - 由 fileIO / fileVault 共用，消除重复定义。
 */
export function getErrMsg(e) {
  if (!e) return '未知错误'
  if (e.message) return e.message
  if (e.target && e.target.error && e.target.error.message) return e.target.error.message
  return '未知错误'
}
