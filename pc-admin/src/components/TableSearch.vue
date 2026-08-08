<template>
  <div class="table-search">
    <el-form
      ref="formRef"
      :model="formData"
      :inline="true"
      class="search-form"
      @submit.prevent
    >
      <el-form-item
        v-for="field in fields"
        :key="field.prop"
        :label="field.label"
        :prop="field.prop"
      >
        <component
          :is="resolveComponent(field)"
          v-model="formData[field.prop]"
          v-bind="resolveProps(field)"
          @keyup.enter="handleSearch"
        >
          <!-- el-select 的选项 -->
          <template v-if="field.type === 'select'">
            <el-option
              v-for="opt in field.options"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </template>
        </component>
      </el-form-item>

      <el-form-item class="search-actions">
        <el-button type="primary" :icon="Search" @click="handleSearch">查询</el-button>
        <el-button :icon="Refresh" @click="handleReset">重置</el-button>
        <slot name="extra-actions"></slot>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import { ElInput, ElSelect, ElDatePicker } from 'element-plus'
import { Refresh, Search } from '@element-plus/icons-vue'

const props = defineProps({
  fields: {
    type: Array,
    default: () => [],
  },
  modelValue: {
    type: Object,
    default: () => ({}),
  },
})

const emit = defineEmits(['update:modelValue', 'search', 'reset'])

const formRef = ref()

// 组件映射表
const componentMap = {
  input: ElInput,
  select: ElSelect,
  date: ElDatePicker,
  daterange: ElDatePicker,
}

// 根据字段类型解析动态组件
const resolveComponent = (field) => {
  return componentMap[field.type] || ElInput
}

// 根据字段配置生成对应的 props
const resolveProps = (field) => {
  const base = {
    placeholder: field.placeholder || `请${field.type === 'select' ? '选择' : '输入'}${field.label}`,
    clearable: field.clearable !== false,
  }

  if (field.type === 'input') {
    return { ...base, prefixIcon: field.prefixIcon }
  }

  if (field.type === 'select') {
    return {
      ...base,
      multiple: field.multiple,
      collapseTags: field.multiple,
      collapseTagsTooltip: field.multiple,
    }
  }

  if (field.type === 'date') {
    return {
      ...base,
      type: field.dateType || 'date',
      valueFormat: field.valueFormat || 'YYYY-MM-DD',
    }
  }

  if (field.type === 'daterange') {
    return {
      ...base,
      type: 'daterange',
      rangeSeparator: '至',
      startPlaceholder: '开始日期',
      endPlaceholder: '结束日期',
      valueFormat: field.valueFormat || 'YYYY-MM-DD',
    }
  }

  return base
}

const buildDefault = () => {
  const obj = {}
  props.fields.forEach((f) => {
    obj[f.prop] = f.default !== undefined ? f.default : ''
  })
  return obj
}

const formData = reactive({ ...buildDefault(), ...props.modelValue })

watch(
  () => props.modelValue,
  (val) => {
    Object.assign(formData, val)
  },
  { deep: true }
)

watch(
  formData,
  (val) => {
    emit('update:modelValue', { ...val })
  },
  { deep: true }
)

const handleSearch = () => {
  emit('search', { ...formData })
}

const handleReset = () => {
  Object.assign(formData, buildDefault())
  formRef.value?.clearValidate()
  emit('reset', { ...formData })
}
</script>

<style lang="scss" scoped>
.table-search {
  padding: 16px 20px;
  border-bottom: 1px solid #f3f4f6;
}

.search-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0;

  :deep(.el-form-item) {
    margin-bottom: 12px;
    margin-right: 16px;
  }

  :deep(.el-form-item__label) {
    font-size: 14px;
    color: #374151;
  }

  :deep(.el-input),
  :deep(.el-select) {
    width: 240px;
  }
}

.search-actions {
  margin-left: auto !important;
  margin-right: 0 !important;

  :deep(.el-input),
  :deep(.el-select) {
    width: auto;
  }
}

/* 平板：缩小字段宽度 */
@media (max-width: 768px) {
  .table-search {
    padding: 16px;
  }

  .search-form {
    :deep(.el-form-item) {
      margin-right: 12px;
    }

    :deep(.el-input),
    :deep(.el-select) {
      width: 180px;
    }
  }
}

/* 手机：字段堆叠，占满宽度 */
@media (max-width: 480px) {
  .table-search {
    padding: 12px;
  }

  .search-form {
    flex-direction: column;

    :deep(.el-form-item) {
      margin-right: 0;
      width: 100%;
    }

    :deep(.el-input),
    :deep(.el-select) {
      width: 100%;
    }

    .search-actions {
      margin-left: 0 !important;
      width: 100%;
    }
  }
}
</style>
