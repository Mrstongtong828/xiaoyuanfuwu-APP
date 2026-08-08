<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="轮播图管理" subtitle="管理小程序首页轮播图">
        <template #buttons>
          <el-button type="primary" :icon="Plus" @click="handleAdd">新增轮播</el-button>
        </template>
      </PageHead>

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="id" label="ID" width="60" />
        <el-table-column label="图片" width="120">
          <template #default="{ row }">
            <el-image
              v-if="row.imageUrl"
              :src="row.imageUrl"
              :preview-src-list="[row.imageUrl]"
              preview-teleported
              fit="cover"
              class="banner-thumb"
            />
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column prop="title" label="标题" min-width="160" />
        <el-table-column prop="link" label="跳转链接" min-width="160" show-overflow-tooltip />
        <el-table-column prop="sort" label="排序" width="80" align="center" />
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 'show'"
              inline-prompt
              active-text="显示"
              inactive-text="隐藏"
              @change="(val) => handleStatusChange(row, val ? 'show' : 'hidden')"
            />
          </template>
        </el-table-column>
        <el-table-column prop="createTime" label="创建时间" width="170" />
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

    <el-dialog v-model="dialogVisible" :title="dialogMode === 'add' ? '新增轮播' : '编辑轮播'" width="560px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="90px">
        <el-form-item label="标题" prop="title">
          <el-input v-model="form.title" placeholder="请输入轮播标题" />
        </el-form-item>
        <el-form-item label="图片地址" prop="imageUrl">
          <el-input v-model="form.imageUrl" placeholder="请输入图片 URL">
            <template #append>
              <el-image
                v-if="form.imageUrl"
                :src="form.imageUrl"
                fit="cover"
                class="form-thumb"
              />
              <span v-else>预览</span>
            </template>
          </el-input>
        </el-form-item>
        <el-form-item label="跳转链接" prop="link">
          <el-input v-model="form.link" placeholder="如：/pages/activity/1" />
        </el-form-item>
        <el-form-item label="排序" prop="sort">
          <el-input-number v-model="form.sort" :min="1" style="width: 100%" />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-radio-group v-model="form.status">
            <el-radio value="show">显示</el-radio>
            <el-radio value="hidden">隐藏</el-radio>
          </el-radio-group>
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
import { getBannerPage, addBanner, updateBanner, updateBannerStatus, deleteBanner } from '@/api/banner'

const statusOptions = [
  { label: '显示', value: 'show' },
  { label: '隐藏', value: 'hidden' },
]

const searchForm = ref({ title: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'title', label: '标题', type: 'input', placeholder: '搜索轮播标题', prefixIcon: Search },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getBannerPage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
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
const form = reactive({ id: null, title: '', imageUrl: '', link: '', sort: 1, status: 'show' })
const rules = {
  title: [{ required: true, message: '请输入标题', trigger: 'blur' }],
  imageUrl: [{ required: true, message: '请输入图片地址', trigger: 'blur' }],
}

const resetForm = () => {
  Object.assign(form, { id: null, title: '', imageUrl: '', link: '', sort: 1, status: 'show' })
  formRef.value?.clearValidate()
}

const handleAdd = () => { dialogMode.value = 'add'; dialogVisible.value = true }
const handleEdit = (row) => { dialogMode.value = 'edit'; Object.assign(form, row); dialogVisible.value = true }

const handleSubmit = async () => {
  try { await formRef.value.validate() } catch (e) { return }
  submitting.value = true
  try {
    if (dialogMode.value === 'add') {
      await addBanner({ ...form })
      ElMessage.success('新增成功')
    } else {
      await updateBanner({ ...form })
      ElMessage.success('更新成功')
    }
    dialogVisible.value = false
    fetchData()
  } finally {
    submitting.value = false
  }
}

const handleStatusChange = async (row, status) => {
  await updateBannerStatus({ id: row.id, status })
  row.status = status
  ElMessage.success('状态已更新')
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除轮播"${row.title}"吗？`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deleteBanner({ id: row.id })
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
.banner-thumb { width: 90px; height: 36px; border-radius: 4px; }
.form-thumb { width: 24px; height: 24px; border-radius: 4px; }
.table-footer { padding: 20px; display: flex; justify-content: flex-end; }
</style>
