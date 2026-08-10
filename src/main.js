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

// 必须在依赖 TextEncoder/crypto 等 Web 标准全局的模块（如 core/crypto.js）之前执行，
// 为 App（app-plus）原生运行时补齐缺失的全局对象，否则「运行到 App 基座」会启动即白屏。
import './polyfills/runtime.js'
import { createSSRApp } from 'vue'
import '@tdesign/uniapp/theme.css'
import '@tdesign/uniapp/icon/icon.css'
import App from './App.vue'

export function createApp() {
  const app = createSSRApp(App)
  return { app }
}
