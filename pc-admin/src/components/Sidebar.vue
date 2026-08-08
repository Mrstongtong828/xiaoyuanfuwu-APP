<template>
  <el-aside :width="isCollapsed ? '64px' : '210px'" class="sidebar">
    <div class="brand">
      <BrandLogo :size="38" />
      <transition name="fade">
        <div v-show="!isCollapsed" class="brand-text">
          <h1 class="brand-title">校园生活服务</h1>
          <span class="brand-tag">管理后台</span>
        </div>
      </transition>
    </div>

    <el-menu
      :default-active="route.path"
      class="el-menu-vertical-demo"
      :collapse="isCollapsed"
      :collapse-transition="false"
      router
    >
      <template v-for="entry in navEntries" :key="entry.key">
        <el-menu-item v-if="entry.type === 'item'" :index="entry.item.path">
          <span class="menu-icon-box">
            <el-icon class="menu-icon-el"><component :is="iconMap[entry.item.meta.icon]" /></el-icon>
          </span>
          <template #title><span>{{ entry.item.meta.title }}</span></template>
        </el-menu-item>
        <el-sub-menu v-else :index="entry.group">
          <template #title>
            <span class="menu-icon-box">
              <el-icon class="menu-icon-el"><component :is="iconMap[groupIconMap[entry.group] || 'Grid']" /></el-icon>
            </span>
            <span>{{ entry.group }}</span>
          </template>
          <el-menu-item v-for="item in entry.items" :key="item.path" :index="item.path">
            <span class="menu-icon-box sub-icon-box">
              <el-icon class="menu-icon-el"><component :is="iconMap[item.meta.icon]" /></el-icon>
            </span>
            <template #title><span>{{ item.meta.title }}</span></template>
          </el-menu-item>
        </el-sub-menu>
      </template>
    </el-menu>
  </el-aside>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  DataAnalysis,
  Goods,
  Van,
  Box,
  Printer,
  Picture,
  User,
  Bell,
  Cellphone,
  Grid,
  Trophy,
  Wallet,
  Guide,
} from '@element-plus/icons-vue'
import { useSidebar } from '@/stores/admin'
import BrandLogo from './BrandLogo.vue'

const iconMap = {
  DataAnalysis,
  Goods,
  Van,
  Box,
  Printer,
  Picture,
  User,
  Bell,
  Cellphone,
  Grid,
  Trophy,
  Wallet,
  Guide,
}

// 分组图标映射
const groupIconMap = {
  小程序管理: 'Cellphone',
  会员体系: 'Wallet',
}

const route = useRoute()
const router = useRouter()

const { isCollapsed } = useSidebar()

const menuItems =
  router.options.routes
    .find((r) => r.path === '/back')
    ?.children.map((child) => ({
      path: child.path,
      meta: child.meta,
    })) || []

// 菜单与路由顺序一致，分组在第一次出现的位置展开。
const navEntries = computed(() => {
  const groups = new Map()
  menuItems.forEach((item) => {
    const group = item.meta?.group
    if (group) groups.set(group, [...(groups.get(group) || []), item])
  })
  const emitted = new Set()
  return menuItems.flatMap((item) => {
    const group = item.meta?.group
    if (!group) return [{ type: 'item', key: item.path, item }]
    if (emitted.has(group)) return []
    emitted.add(group)
    return [{ type: 'group', key: group, group, items: groups.get(group) || [] }]
  })
})
</script>

<style lang="scss" scoped>
.sidebar {
  height: 100vh;
  border-right: 1px solid var(--line);
  background: var(--sidebar-surface);
  display: flex;
  flex-direction: column;
  transition: width var(--td-duration-slow) var(--td-easing-standard);
  overflow: hidden;

  .brand {
    height: 74px;
    display: flex;
    align-items: center;
    padding: 0 16px;
    gap: 10px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;

    .brand-text {
      display: flex;
      flex-direction: column;
      justify-content: center;
      line-height: 1.2;

      .brand-title {
        margin: 0;
        font: 600 16px/1.2 Georgia, 'Songti SC', serif;
        color: var(--text-1);
      }

      .brand-tag {
        margin-top: 4px;
        font-size: 11px;
        color: var(--text-3);
        background: var(--surface-muted);
        border-radius: 999px;
        padding: 1px 6px;
        display: inline-block;
        width: fit-content;
      }
    }
  }

  .el-menu {
    flex: 1;
    border-right: none;
    background: transparent;
    padding-top: 10px;
    overflow-y: auto;
    overflow-x: hidden;

    &:not(.el-menu--collapse) {
      width: 100%;
    }

    .el-menu-item {
      margin: 4px 10px;
      border-radius: 8px;
      height: 44px;
      line-height: 44px;
      color: var(--text-2);

      &:hover,
      &.is-active {
        background-color: var(--accent-soft);
        color: var(--accent-strong);

        .menu-icon-box {
          background-color: var(--accent);
          color: #fff;
        }
      }
    }

    .menu-icon-box {
      width: 28px;
      height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background-color: var(--surface-muted);
      border-radius: 8px;
      margin-right: 10px;
      vertical-align: middle;
      transition: all var(--td-duration-base) var(--td-easing-standard);
      flex-shrink: 0;

      .menu-icon-el {
        font-size: 16px;
        color: var(--text-2);
      }
    }
  }
}

:deep(.el-sub-menu__title) {
  color: var(--text-2);
}

:deep(.el-menu-item.is-active) {
  color: var(--accent-strong);
}

/* sub-menu 标题样式 */
:deep(.el-sub-menu__title) {
  margin: 4px 10px;
  border-radius: 8px;
  height: 44px;
  line-height: 44px;

  &:hover {
    background-color: var(--accent-soft);
    color: var(--accent-strong);

    .menu-icon-box {
      background-color: var(--accent);
      color: #fff;
    }
  }
}

:deep(.el-sub-menu.is-active > .el-sub-menu__title) {
  color: #ea580c;
}

/* 折叠状态下菜单项居中 */
:deep(.el-menu--collapse) {
  width: 64px;

  .el-menu-item {
    margin: 4px 8px;
    padding: 0 !important;
    justify-content: center;

    .menu-icon-box {
      margin-right: 0;
    }
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--td-duration-base) var(--td-easing-standard);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
