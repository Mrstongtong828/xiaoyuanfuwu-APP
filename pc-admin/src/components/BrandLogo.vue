<template>
  <div class="brand-logo" :style="boxStyle">
    <svg viewBox="0 0 48 48" :width="inner" :height="inner" aria-hidden="true">
      <defs>
        <linearGradient id="brandLogoBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#d67658" />
        <stop offset="1" stop-color="#a84d35" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="10" fill="url(#brandLogoBg)" />
      <path
        d="M24 10l14 8v12l-14 8-14-8V18z"
        fill="none"
        stroke="#fff"
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      <circle cx="24" cy="24" r="4" fill="#fff" />
    </svg>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  size: {
    type: Number,
    default: 38,
  },
})

const inner = computed(() => Math.max(props.size - 8, 12))
const boxStyle = computed(() => ({
  width: props.size + 'px',
  height: props.size + 'px',
}))
</script>

<style scoped>
.brand-logo {
  border-radius: 8px;
  overflow: hidden;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
</style>
