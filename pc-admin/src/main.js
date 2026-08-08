import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import { ElMessage } from 'element-plus'
import 'element-plus/dist/index.css'
import './style.css'
import './styles/motion.css'
import App from './App.vue'
import router from './router'
import { useUserStore } from './stores/user'

const savedTheme = localStorage.getItem('admin-theme') || 'light'
document.documentElement.dataset.theme = savedTheme

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)
app.use(ElementPlus)

window.addEventListener('cloudbase:auth-required', (event) => {
  const userStore = useUserStore(pinia)
  userStore.reset()
  if (router.currentRoute.value.path === '/auth/login') return
  const redirect = router.currentRoute.value.fullPath
  ElMessage.warning(event.detail?.message || '登录状态已失效，请重新登录')
  router.replace({ path: '/auth/login', query: { redirect } })
})

app.mount('#app')

// 启用本地 Mock：后端就绪后将 .env 中 VITE_USE_MOCK 改为 false 即可
if (import.meta.env.VITE_USE_MOCK === 'true') {
  import('./mock')
}
