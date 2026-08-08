<template>
  <div class="page-head">
    <div class="head-left">
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="subtitle" class="page-subtitle">{{ subtitle }}</p>
    </div>
    <div class="head-right">
      <slot name="buttons"></slot>
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: {
    type: String,
    default: '页面标题',
  },
  subtitle: {
    type: String,
    default: '',
  },
})
</script>

<style lang="scss" scoped>
.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 24px;
  border-bottom: 1px solid var(--line);
}

.head-left {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.page-title {
  margin: 0;
  font: 500 24px/1.2 Georgia, 'Songti SC', serif;
  color: var(--text-1);
}

.page-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--text-2);
}

.head-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

@media (max-width: 640px) {
  .page-head {
    align-items: stretch;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
  }

  .page-title { font-size: 21px; }
  .page-subtitle { line-height: 1.6; }
  .head-right {
    justify-content: flex-start;
    width: 100%;
    overflow-x: auto;
    padding-bottom: 2px;
  }
  .head-right :deep(> *) { flex: 0 0 auto; }
}
</style>
