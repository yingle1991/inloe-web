import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 业务 API 地址；默认指向本地 18081（覆盖 jar 后的验证实例）
const target = process.env.INLOE_API || 'http://127.0.0.1:18081'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      // /login 页面属于后端表单登录页，SPA 自有 /login 路由，这里只转发其 POST/其余路径
      '/api': { target, changeOrigin: false },
      '/logout': { target, changeOrigin: false },
      // /workbench 归前端业务端；后端服务端页（任务/投标等）按子路径转发避冲突
      '/workbench/tasks': { target, changeOrigin: false },
      '/workbench/bid': { target, changeOrigin: false },
      '/workbench/materials': { target, changeOrigin: false },
      '/workbench/hr': { target, changeOrigin: false },
      '/workbench/approvals': { target, changeOrigin: false },
    },
  },
})
