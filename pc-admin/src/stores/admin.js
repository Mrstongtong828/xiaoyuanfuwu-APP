import { defineStore } from 'pinia'
import { ref } from 'vue'

// 全局 reactive state，确保跨模块共享同一实例
const isCollapsed = ref(
  typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches
)

const toggleCollapsed = () => {
  isCollapsed.value = !isCollapsed.value
}

// Pinia store 定义
export const useAdminStore = defineStore('admin', () => {
  return {
    isCollapsed,
    toggleCollapsed,
  }
})

// 兼容 composable（开发环境 fallback，避免模块实例重复问题）
export function useSidebar() {
  return {
    isCollapsed,
    toggleCollapsed,
  }
}
