import { createRouter, createWebHistory } from 'vue-router'
import backendLayout from '@/components/backendLayout.vue'
import { isCloudMode } from '@/config/dataSource'
import { clearAdminLocalSession, getCloudSession } from '@/utils/cloudbase'

const routes = [
  {
    path: '/pickup-mobile',
    name: 'pickup-mobile',
    component: () => import('@/views/pickupMobile.vue'),
    meta: { title: '取件码查询预览', public: true },
  },
  {
    path: '/auth',
    redirect: '/auth/login',
  },
  {
    path: '/auth/login',
    name: 'login',
    component: () => import('@/views/login.vue'),
    meta: { title: '登录' },
  },
  {
    path: '/back',
    name: 'back',
    component: backendLayout,
    redirect: '/dashboard',
    children: [
      {
        path: '/dashboard',
        component: () => import('@/views/dashboard.vue'),
        meta: { title: '数据分析', icon: 'DataAnalysis' },
      },
      {
        path: '/secondhand',
        component: () => import('@/views/secondhand.vue'),
        meta: { title: '二手市场', icon: 'Goods' },
      },
      {
        path: '/errand',
        component: () => import('@/views/errand.vue'),
        meta: { title: '跑腿', icon: 'Van' },
      },
      {
        path: '/pickup',
        component: () => import('@/views/pickup.vue'),
        meta: { title: '取件码查询', icon: 'Box' },
      },
      {
        path: '/membership',
        component: () => import('@/views/membership.vue'),
        meta: { title: '会员管理', icon: 'Trophy', group: '会员体系' },
      },
      {
        path: '/print',
        component: () => import('@/views/print.vue'),
        meta: { title: '打印下单', icon: 'Printer' },
      },
      {
        path: '/banner',
        component: () => import('@/views/banner.vue'),
        meta: { title: '轮播图管理', icon: 'Picture', group: '小程序管理' },
      },
      {
        path: '/user',
        component: () => import('@/views/user.vue'),
        meta: { title: '用户管理', icon: 'User', group: '小程序管理' },
      },
      {
        path: '/app-config',
        component: () => import('@/views/app-config.vue'),
        meta: { title: '新手引导配置', icon: 'Guide', group: '小程序管理' },
      },
      {
        path: '/notice',
        component: () => import('@/views/notice.vue'),
        meta: { title: '公告管理', icon: 'Bell', group: '小程序管理' },
      },
    ],
  },
  { path: '/', redirect: '/dashboard' },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

// 登录守卫：除 /auth 外均需登录
router.beforeEach((to) => {
  if (to.path.startsWith('/auth') || to.meta?.public) {
    return true
  }
  if (isCloudMode()) {
    return getCloudSession()
      .then((session) => {
        if (session) return true
        clearAdminLocalSession()
        return { path: '/auth/login', query: { redirect: to.fullPath } }
      })
      .catch(() => {
        clearAdminLocalSession()
        return { path: '/auth/login', query: { redirect: to.fullPath } }
      })
  }
  const token = localStorage.getItem('token')
  if (!token) {
    return '/auth/login'
  }
  return true
})

export default router
