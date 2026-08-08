<script setup>
import { RouterView } from 'vue-router'
import Sidebar from './Sidebar.vue'
import Navbar from './Navbar.vue'
</script>

<template>
  <div class="backend-layout">
    <el-container>
      <Sidebar />
      <el-container class="main-container">
        <el-header class="header-wrapper">
          <Navbar />
        </el-header>
        <el-main class="main-content">
          <RouterView v-slot="{ Component }">
            <transition name="page-transition" mode="out-in">
              <component :is="Component" />
            </transition>
          </RouterView>
        </el-main>
      </el-container>
    </el-container>
  </div>
</template>

<style lang="scss" scoped>
.backend-layout {
  height: 100vh;

  .header-wrapper {
    height: 56px !important;
    padding: 0;
  }

  .main-container {
    height: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .main-content {
    flex: 1;
    min-width: 0;
    padding: 0;
    background-color: var(--surface-0);
    overflow-y: auto;
    transition: background-color var(--td-duration-moderate) var(--td-easing-standard);
  }
}
</style>
