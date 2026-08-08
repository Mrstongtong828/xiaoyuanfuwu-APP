<template>
  <el-tag
    :type="isCloud ? 'success' : 'info'"
    effect="light"
    class="ds-badge"
    @click="handleClick"
  >
    <el-icon class="ds-icon"><component :is="isCloud ? MostlyCloudy : ColdDrink" /></el-icon>
    <span>{{ label }}</span>
    <el-divider direction="vertical" />
    <span class="ds-action">点击切换</span>
  </el-tag>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { MostlyCloudy, ColdDrink } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getDataSourceMode, setDataSourceMode, DATA_SOURCE_MODES } from '@/config/dataSource'

const mode = ref(getDataSourceMode())
const isCloud = computed(() => mode.value === DATA_SOURCE_MODES.CLOUD)
const label = computed(() => (isCloud.value ? '数据源：云数据库 (CloudBase)' : '数据源：本地 Mock'))

async function handleClick() {
  const next = isCloud.value ? DATA_SOURCE_MODES.MOCK : DATA_SOURCE_MODES.CLOUD
  const nextLabel = next === DATA_SOURCE_MODES.CLOUD ? '云数据库 (真实数据)' : '本地 Mock (模拟数据)'
  try {
    await ElMessageBox.confirm(
      `将切换为「${nextLabel}」模式，切换后页面将自动刷新，是否继续？`,
      '切换数据源模式',
      { confirmButtonText: '确定切换', cancelButtonText: '取消', type: 'info' }
    )
    setDataSourceMode(next)
    mode.value = next
    ElMessage.success(`已切换为 ${nextLabel}，即将刷新`)
    setTimeout(() => window.location.reload(), 500)
  } catch (_) {
    // 取消操作
  }
}

watch(
  () => localStorage.getItem('dataSourceMode'),
  (v) => {
    if (v) mode.value = v
  }
)
</script>

<style lang="scss" scoped>
.ds-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
  padding: 4px 10px;
  font-size: 12px;
  transition: transform var(--td-duration-base) var(--td-easing-standard);

  &:hover {
    transform: translateY(-1px);
  }

  .ds-icon {
    font-size: 14px;
  }

  .ds-action {
    opacity: 0.7;
    font-size: 11px;
  }
}
</style>
