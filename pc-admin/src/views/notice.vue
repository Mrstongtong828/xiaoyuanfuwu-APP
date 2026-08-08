<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="公告管理" subtitle="管理小程序首页公告">
        <template #buttons>
          <el-button type="primary" :icon="Plus" @click="handleAdd">发布公告</el-button>
        </template>
      </PageHead>

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="id" label="ID" width="60" />
        <el-table-column prop="title" label="标题" min-width="200">
          <template #default="{ row }">
            <span class="notice-title">
              <el-tag v-if="row.top" type="danger" size="small" effect="dark">置顶</el-tag>
              {{ row.title }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="content" label="内容摘要" min-width="240" show-overflow-tooltip />
        <el-table-column label="发布范围" width="100">
          <template #default="{ row }">{{ scopeMap[row.scope] || row.scope }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="row.status === 'published' ? 'success' : 'info'" effect="light">
              {{ row.status === 'published' ? '已发布' : '草稿' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="publishTime" label="发布时间" width="170">
          <template #default="{ row }">{{ row.publishTime || '-' }}</template>
        </el-table-column>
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

    <el-dialog v-model="dialogVisible" :title="dialogMode === 'add' ? '发布公告' : '编辑公告'" width="620px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="90px">
        <el-form-item label="标题" prop="title">
          <el-input v-model="form.title" placeholder="请输入公告标题" />
        </el-form-item>
        <el-form-item label="内容" prop="content">
          <el-input v-model="form.content" type="textarea" :rows="5" placeholder="请输入公告内容" />
        </el-form-item>
        <el-form-item label="发布范围" prop="scope">
          <el-select v-model="form.scope" placeholder="请选择发布范围" style="width: 100%">
            <el-option v-for="o in scopeOptions" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-radio-group v-model="form.status">
            <el-radio value="published">立即发布</el-radio>
            <el-radio value="draft">存为草稿</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="置顶">
          <el-switch v-model="form.top" />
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
import { getNoticePage, addNotice, updateNotice, deleteNotice } from '@/api/notice'

const scopeOptions = [
  { label: '全部用户', value: 'all' },
  { label: '仅新生', value: 'freshman' },
]
const scopeMap = { all: '全部用户', freshman: '仅新生' }
const statusOptions = [
  { label: '已发布', value: 'published' },
  { label: '草稿', value: 'draft' },
]

const searchForm = ref({ title: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'title', label: '标题', type: 'input', placeholder: '搜索公告标题', prefixIcon: Search },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getNoticePage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
    tableData.value = res.data.list
    total.value = res.data.total
  } finally {
    loading.value = false
  }
}

const handleSearch = () => { currentPage.value = 1; fetchData() }
const handleReset = () => { currentPage.value = 1; fetchData() }

const dialogVisible = ref(false)
const dialogMode = ref('add')
const submitting = ref(false)
const formRef = ref()
const form = reactive({ id: null, title: '', content: '', scope: 'all', status: 'published', top: false })
const rules = {
  title: [{ required: true, message: '请输入标题', trigger: 'blur' }],
  content: [{ required: true, message: '请输入内容', trigger: 'blur' }],
  scope: [{ required: true, message: '请选择发布范围', trigger: 'change' }],
}

const resetForm = () => {
  Object.assign(form, { id: null, title: '', content: '', scope: 'all', status: 'published', top: false })
  formRef.value?.clearValidate()
}

const handleAdd = () => { dialogMode.value = 'add'; dialogVisible.value = true }
const handleEdit = (row) => { dialogMode.value = 'edit'; Object.assign(form, row); form.top = !!row.top; dialogVisible.value = true }

const handleSubmit = async () => {
  try { await formRef.value.validate() } catch (e) { return }
  submitting.value = true
  try {
    if (dialogMode.value === 'add') {
      await addNotice({ ...form })
      ElMessage.success('发布成功')
    } else {
      await updateNotice({ ...form })
      ElMessage.success('更新成功')
    }
    dialogVisible.value = false
    fetchData()
  } finally {
    submitting.value = false
  }
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除公告"${row.title}"吗？`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deleteNotice({ id: row.id })
      ElMessage.success('删除成功')
      fetchData()
    })
    .catch(() => {})
}

onMounted(fetchData)
</script>

<style lang="scss" scoped>
.page-content { padding: 24px; }
.table-container { background: var(--surface-2); border-radius: 8px; box-shadow: var(--shadow-soft); overflow: hidden; }
.data-table :deep(.el-table__header-wrapper th) { background: var(--surface-muted); color: var(--text-2); font-weight: 600; }
.notice-title { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; color: var(--text-1); }
.table-footer { padding: 20px; display: flex; justify-content: flex-end; }
</style>
