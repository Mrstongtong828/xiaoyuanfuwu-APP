<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="二手市场" subtitle="管理校园二手闲置商品">
        <template #buttons>
          <el-button type="primary" :icon="Plus" @click="handleAdd">新增商品</el-button>
        </template>
      </PageHead>

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="id" label="ID" width="60" />
        <el-table-column prop="title" label="商品标题" min-width="180" />
        <el-table-column prop="category" label="分类" width="120">
          <template #default="{ row }">
            <el-tag effect="light" type="warning">{{ row.category }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="price" label="价格(元)" width="100" align="center">
          <template #default="{ row }">
            <span class="price">¥{{ row.price }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="seller" label="卖家" width="100" />
        <el-table-column prop="views" label="浏览量" width="90" align="center" />
        <el-table-column label="状态" width="130">
          <template #default="{ row }">
            <el-select
              :model-value="row.status"
              size="small"
              style="width: 100px"
              @change="(val) => handleStatusChange(row, val)"
            >
              <el-option v-for="o in statusOptions" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column prop="createTime" label="发布时间" width="170" />
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button size="small" type="primary" :icon="Edit" @click="handleEdit(row)">编辑</el-button>
            <el-button size="small" type="danger" :icon="Delete" @click="handleDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[10, 20, 50]"
          :total="total"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="fetchData"
          @size-change="fetchData"
        />
      </div>
    </div>

    <!-- 新增/编辑弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="dialogMode === 'add' ? '新增商品' : '编辑商品'"
      width="520px"
      @closed="resetForm"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item label="标题" prop="title">
          <el-input v-model="form.title" placeholder="请输入商品标题" />
        </el-form-item>
        <el-form-item label="分类" prop="category">
          <el-select v-model="form.category" placeholder="请选择分类" style="width: 100%">
            <el-option v-for="o in categoryOptions" :key="o" :label="o" :value="o" />
          </el-select>
        </el-form-item>
        <el-form-item label="价格" prop="price">
          <el-input-number v-model="form.price" :min="0" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item label="卖家" prop="seller">
          <el-input v-model="form.seller" placeholder="请输入卖家昵称" />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-select v-model="form.status" placeholder="请选择状态" style="width: 100%">
            <el-option v-for="o in statusOptions" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { Plus, Edit, Delete, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHead from '@/components/PageHead.vue'
import TableSearch from '@/components/TableSearch.vue'
import {
  getSecondhandPage,
  addSecondhand,
  updateSecondhand,
  updateSecondhandStatus,
  deleteSecondhand,
} from '@/api/secondhand'

const categoryOptions = ['数码电子', '图书教材', '生活用品', '服装鞋包', '运动器材', '其他']
const statusOptions = [
  { label: '在售', value: 'on_sale' },
  { label: '已售', value: 'sold' },
  { label: '下架', value: 'off_shelf' },
]

const searchForm = ref({ title: '', category: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'title', label: '标题', type: 'input', placeholder: '搜索商品标题', prefixIcon: Search },
  { prop: 'category', label: '分类', type: 'select', placeholder: '全部分类', options: categoryOptions.map((c) => ({ label: c, value: c })) },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSecondhandPage({
      page: currentPage.value,
      pageSize: pageSize.value,
      ...searchForm.value,
    })
    tableData.value = res.data.list
    total.value = res.data.total
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  currentPage.value = 1
  fetchData()
}

const handleReset = () => {
  currentPage.value = 1
  fetchData()
}

// 弹窗
const dialogVisible = ref(false)
const dialogMode = ref('add')
const submitting = ref(false)
const formRef = ref()
const form = reactive({ id: null, title: '', category: '', price: 0, seller: '', status: 'on_sale' })
const rules = {
  title: [{ required: true, message: '请输入标题', trigger: 'blur' }],
  category: [{ required: true, message: '请选择分类', trigger: 'change' }],
  price: [{ required: true, message: '请输入价格', trigger: 'blur' }],
  seller: [{ required: true, message: '请输入卖家', trigger: 'blur' }],
}

const resetForm = () => {
  Object.assign(form, { id: null, title: '', category: '', price: 0, seller: '', status: 'on_sale' })
  formRef.value?.clearValidate()
}

const handleAdd = () => {
  dialogMode.value = 'add'
  dialogVisible.value = true
}

const handleEdit = (row) => {
  dialogMode.value = 'edit'
  Object.assign(form, row)
  dialogVisible.value = true
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
  } catch (e) {
    return
  }
  submitting.value = true
  try {
    if (dialogMode.value === 'add') {
      await addSecondhand({ ...form })
      ElMessage.success('新增成功')
    } else {
      await updateSecondhand({ ...form })
      ElMessage.success('更新成功')
    }
    dialogVisible.value = false
    fetchData()
  } finally {
    submitting.value = false
  }
}

const handleStatusChange = async (row, status) => {
  await updateSecondhandStatus({ id: row.id, status })
  row.status = status
  ElMessage.success('状态已更新')
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除商品"${row.title}"吗？`, '提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning',
  })
    .then(async () => {
      await deleteSecondhand({ id: row.id })
      ElMessage.success('删除成功')
      fetchData()
    })
    .catch(() => {})
}

onMounted(fetchData)
</script>

<style lang="scss" scoped>
.page-content {
  padding: 24px;
}

.table-container {
  background: var(--surface-2);
  border-radius: 8px;
  box-shadow: var(--shadow-soft);
  overflow: hidden;
}

.data-table {
  :deep(.el-table__header-wrapper th) {
    background: var(--surface-muted);
    color: var(--text-2);
    font-weight: 600;
  }
}

.price {
  color: #ea580c;
  font-weight: 600;
}

.table-footer {
  padding: 20px;
  display: flex;
  justify-content: flex-end;
}
</style>
