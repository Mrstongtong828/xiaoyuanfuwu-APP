<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="跑腿管理" subtitle="管理校园跑腿代办订单">
        <template #buttons>
          <el-button type="primary" :icon="Plus" @click="handleAdd">新增订单</el-button>
        </template>
      </PageHead>

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="orderNo" label="订单号" width="150" />
        <el-table-column label="类型" width="110">
          <template #default="{ row }">
            <el-tag effect="light">{{ typeMap[row.type] }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="fromAddress" label="取件地址" min-width="120" />
        <el-table-column prop="toAddress" label="送达地址" min-width="120" />
        <el-table-column prop="fee" label="报酬(元)" width="90" align="center">
          <template #default="{ row }"><span class="price">¥{{ row.fee }}</span></template>
        </el-table-column>
        <el-table-column prop="publisher" label="发布人" width="90" />
        <el-table-column prop="runner" label="跑腿员" width="90">
          <template #default="{ row }">{{ row.runner || '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="130">
          <template #default="{ row }">
            <el-select :model-value="row.status" size="small" style="width: 110px" @change="(v) => handleStatusChange(row, v)">
              <el-option v-for="o in statusOptions" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column prop="createTime" label="下单时间" width="170" />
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

    <el-dialog v-model="dialogVisible" :title="dialogMode === 'add' ? '新增订单' : '编辑订单'" width="540px" @closed="resetForm">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="90px">
        <el-form-item label="类型" prop="type">
          <el-select v-model="form.type" placeholder="请选择类型" style="width: 100%">
            <el-option v-for="o in typeOptions" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="取件地址" prop="fromAddress">
          <el-input v-model="form.fromAddress" placeholder="请输入取件地址" />
        </el-form-item>
        <el-form-item label="送达地址" prop="toAddress">
          <el-input v-model="form.toAddress" placeholder="请输入送达地址" />
        </el-form-item>
        <el-form-item label="报酬" prop="fee">
          <el-input-number v-model="form.fee" :min="0" :precision="1" style="width: 100%" />
        </el-form-item>
        <el-form-item label="发布人" prop="publisher">
          <el-input v-model="form.publisher" placeholder="请输入发布人" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" placeholder="如：加急、大件等" />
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
import { getErrandPage, addErrand, updateErrand, updateErrandStatus, deleteErrand } from '@/api/errand'

const typeOptions = [
  { label: '代取快递', value: 'pickup' },
  { label: '代买物品', value: 'purchase' },
  { label: '代送物品', value: 'deliver' },
]
const typeMap = { pickup: '代取快递', purchase: '代买物品', deliver: '代送物品' }
const statusOptions = [
  { label: '待接单', value: 'pending' },
  { label: '进行中', value: 'doing' },
  { label: '已完成', value: 'done' },
  { label: '已取消', value: 'cancelled' },
]

const searchForm = ref({ orderNo: '', type: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'orderNo', label: '订单号', type: 'input', placeholder: '搜索订单号', prefixIcon: Search },
  { prop: 'type', label: '类型', type: 'select', placeholder: '全部类型', options: typeOptions },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getErrandPage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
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
const form = reactive({ id: null, type: 'pickup', fromAddress: '', toAddress: '', fee: 5, publisher: '', remark: '' })
const rules = {
  type: [{ required: true, message: '请选择类型', trigger: 'change' }],
  fromAddress: [{ required: true, message: '请输入取件地址', trigger: 'blur' }],
  toAddress: [{ required: true, message: '请输入送达地址', trigger: 'blur' }],
  fee: [{ required: true, message: '请输入报酬', trigger: 'blur' }],
  publisher: [{ required: true, message: '请输入发布人', trigger: 'blur' }],
}

const resetForm = () => {
  Object.assign(form, { id: null, type: 'pickup', fromAddress: '', toAddress: '', fee: 5, publisher: '', remark: '' })
  formRef.value?.clearValidate()
}

const handleAdd = () => { dialogMode.value = 'add'; dialogVisible.value = true }
const handleEdit = (row) => { dialogMode.value = 'edit'; Object.assign(form, row); dialogVisible.value = true }

const handleSubmit = async () => {
  try { await formRef.value.validate() } catch (e) { return }
  submitting.value = true
  try {
    if (dialogMode.value === 'add') {
      await addErrand({ ...form })
      ElMessage.success('新增成功')
    } else {
      await updateErrand({ ...form })
      ElMessage.success('更新成功')
    }
    dialogVisible.value = false
    fetchData()
  } finally {
    submitting.value = false
  }
}

const handleStatusChange = async (row, status) => {
  await updateErrandStatus({ id: row.id, status })
  row.status = status
  ElMessage.success('状态已更新')
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除订单"${row.orderNo}"吗？`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deleteErrand({ id: row.id })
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
.price { color: #ea580c; font-weight: 600; }
.table-footer { padding: 20px; display: flex; justify-content: flex-end; }
</style>
