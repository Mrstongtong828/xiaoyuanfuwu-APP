<template>
  <div class="navbar">
    <div class="navbar-left">
      <div class="collapse-btn" @click="toggleCollapsed">
        <el-icon class="collapse-icon" :class="{ 'is-collapsed': isCollapsed }">
          <Fold v-if="!isCollapsed" />
          <Expand v-else />
        </el-icon>
      </div>
      <el-breadcrumb separator="/">
        <el-breadcrumb-item :to="{ path: '/dashboard' }">首页</el-breadcrumb-item>
        <el-breadcrumb-item v-if="route.meta?.group">{{ route.meta.group }}</el-breadcrumb-item>
        <el-breadcrumb-item>{{ currentTitle }}</el-breadcrumb-item>
      </el-breadcrumb>
    </div>

    <div class="navbar-right">
      <button class="nav-icon-btn" :title="isDark ? '切换浅色模式' : '切换深色模式'" @click="toggleTheme">
        <el-icon class="nav-icon"><Sunny v-if="isDark" /><Moon v-else /></el-icon>
      </button>
      <button class="nav-icon-btn" title="通知">
        <el-icon class="nav-icon"><Bell /></el-icon>
        <span class="notification-dot"></span>
      </button>
      <button class="nav-icon-btn" title="设置">
        <el-icon class="nav-icon"><Setting /></el-icon>
      </button>

      <el-dropdown trigger="click" @command="handleCommand">
        <div class="user-box">
          <el-avatar :size="32" class="user-avatar">管</el-avatar>
          <span class="user-name">{{ displayName }}</span>
          <el-icon class="caret-icon"><ArrowDown /></el-icon>
        </div>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="profile">
              <el-icon><User /></el-icon>
              个人中心
            </el-dropdown-item>
            <el-dropdown-item command="setting">
              <el-icon><Setting /></el-icon>
              账户设置
            </el-dropdown-item>
            <el-dropdown-item command="logout" divided>
              <el-icon><SwitchButton /></el-icon>
              退出登录
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Bell, Setting, User, SwitchButton, ArrowDown, Fold, Expand, Moon, Sunny
} from '@element-plus/icons-vue'
import { useSidebar } from '@/stores/admin'
import { useUserStore } from '@/stores/user'

const route = useRoute()
const router = useRouter()
const { isCollapsed, toggleCollapsed } = useSidebar()
const userStore = useUserStore()
const isDark = ref(document.documentElement.dataset.theme === 'dark')

const currentTitle = computed(() => route.meta?.title || '控制台')
const displayName = computed(() => userStore.userInfo?.nickname || userStore.userInfo?.username || '管理员')

const toggleTheme = () => {
  isDark.value = !isDark.value
  const theme = isDark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  localStorage.setItem('admin-theme', theme)
}

const handleCommand = async (cmd) => {
  if (cmd === 'logout') {
    await userStore.logout()
    router.replace('/auth/login')
  }
}
</script>

<style lang="scss" scoped>
.navbar {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  background: color-mix(in srgb, var(--surface-1) 92%, transparent);
  border-bottom: 1px solid var(--line);
  backdrop-filter: blur(14px);
}

.navbar-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color var(--td-duration-base) var(--td-easing-standard), transform var(--td-duration-base) var(--td-easing-standard);

  &:hover {
    background-color: var(--surface-muted);
    transform: translateY(-1px);
  }

  .collapse-icon {
    font-size: 20px;
    color: var(--text-2);
    transition: transform var(--td-duration-moderate) var(--td-easing-standard);

    &.is-collapsed {
      transform: rotate(180deg);
    }
  }
}

.navbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-icon-btn {
  position: relative;
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  cursor: pointer;
  transition: background-color var(--td-duration-base) var(--td-easing-standard), transform var(--td-duration-base) var(--td-easing-standard);

  &:hover {
    background-color: var(--surface-muted);
    transform: translateY(-1px);
  }
}

.nav-icon {
  font-size: 18px;
  color: var(--text-2);
}

.notification-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 3px var(--surface-1);
}

.user-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color var(--td-duration-base) var(--td-easing-standard), transform var(--td-duration-base) var(--td-easing-standard);

  &:hover {
    background-color: var(--surface-muted);
    transform: translateY(-1px);
  }
}

.user-avatar {
  background: var(--accent);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
}

.user-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
}

.caret-icon {
  font-size: 12px;
  color: var(--text-3);
}

:deep(.el-breadcrumb__inner) {
  font-size: 14px;
  color: var(--text-2);
}

:deep(.el-breadcrumb__inner.is-link) {
  color: var(--text-2);

  &::before {
    color: var(--line-strong);
  }
}

:deep(.el-breadcrumb__separator) {
  color: var(--line-strong);
  margin: 0 8px;
}

@media (max-width: 760px) {
  .navbar { padding: 0 8px; }
  .navbar-left { gap: 0; }
  .navbar-left :deep(.el-breadcrumb) { display: none; }
  .navbar-right { gap: 2px; }
  .navbar-right > .nav-icon-btn:nth-child(2),
  .navbar-right > .nav-icon-btn:nth-child(3) { display: none; }
  .user-box { padding: 4px; }
  .user-name,
  .caret-icon { display: none; }
}
</style>
