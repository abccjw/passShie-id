// 必须在依赖 TextEncoder/crypto 等 Web 标准全局的模块（如 core/crypto.js）之前执行，
// 为 App（app-plus）原生运行时补齐缺失的全局对象，否则「运行到 App 基座」会启动即白屏。
import './polyfills/runtime.js'
import { createSSRApp } from 'vue'
import '@tdesign/uniapp/theme.css'
import App from './App.vue'

export function createApp() {
  const app = createSSRApp(App)
  return { app }
}
