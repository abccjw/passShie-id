import { defineConfig } from 'vite'
import uniPkg from '@dcloudio/vite-plugin-uni'

// vitest 加载本配置时需跳过 uni 插件与平台环境变量，避免干扰单元测试。
const isTest = !!process.env.VITEST || process.env.NODE_ENV === 'test'

if (!isTest) {
  // 该 alpha 版 uni-app CLI 对 app 平台默认导向 uvue（uts）编译，
  // 与标准 vue3 SFC 不兼容；强制使用传统 app-plus（标准 vue3）编译。
  process.env.UNI_APP_X = process.env.UNI_APP_X || 'false'
  process.env.UNI_PLATFORM = process.env.UNI_PLATFORM || 'app'
}

// 该 alpha 版为 CJS 包，ESM 默认导入拿到的是 module.exports 整体，
// 真正的插件工厂在 .default 上。
const uni = uniPkg.default || uniPkg

export default defineConfig({
  plugins: isTest ? [] : [uni()],
  css: {
    preprocessorOptions: {
      scss: {
        quietDeps: true,
        silenceDeprecations: ['legacy-js-api'],
      },
    },
  },
})
