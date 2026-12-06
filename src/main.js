import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'
import 'element-plus/dist/index.css'
import './styles.css'
import App from './App.vue'
import router from './router'
import { currentUser } from './api'

router.beforeEach(async (to) => {
  if (to.meta.public) return true
  try {
    await currentUser()
    return true
  } catch {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
})

createApp(App).use(ElementPlus, { locale: zhCn }).use(router).mount('#app')
