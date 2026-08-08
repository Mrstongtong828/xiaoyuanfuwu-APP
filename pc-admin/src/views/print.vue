<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="打印订单" subtitle="管理在线打印下单订单" />

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="orderNo" label="订单号" width="150" />
        <el-table-column prop="fileName" label="文件名" min-width="160" />
        <el-table-column label="规格" width="90">
          <template #default="{ row }">
            <el-tag :type="row.spec === 'color' ? 'danger' : 'info'" effect="light">
              {{ row.spec === 'color' ? '彩印' : '黑白' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="面" width="80">
          <template #default="{ row }">{{ row.side === 'double' ? '双面' : '单面' }}</template>
        </el-table-column>
        <el-table-column prop="copies" label="份数" width="70" align="center" />
        <el-table-column prop="pages" label="页数" width="70" align="center" />
        <el-table-column prop="amount" label="金额(元)" width="100" align="center">
          <template #default="{ row }"><span class="price">¥{{ row.amount }}</span></template>
        </el-table-column>
        <el-table-column prop="user" label="下单人" width="90" />
        <el-table-column label="状态" width="130">
          <template #default="{ row }">
            <el-select :model-value="row.status" size="small" style="width: 110px" @change="(v) => handleStatusChange(row, v)">
              <el-option v-for="o in statusOptions" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column prop="orderTime" label="下单时间" width="170" />
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="{ row }">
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
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { Delete, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHead from '@/components/PageHead.vue'
import TableSearch from '@/components/TableSearch.vue'
import { getPrintPage, updatePrintStatus, deletePrint } from '@/api/print'

const statusOptions = [
  { label: '待打印', value: 'pending' },
  { label: '打印中', value: 'printing' },
  { label: '已完成', value: 'done' },
  { label: '已取消', value: 'cancelled' },
]

const searchForm = ref({ orderNo: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'orderNo', label: '订单号', type: 'input', placeholder: '搜索订单号', prefixIcon: Search },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getPrintPage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
    tableData.value = res.data.list
    total.value = res.data.total
  } finally {
    loading.value = false
  }
}

const handleSearch = () => { currentPage.value = 1; fetchData() }
const handleReset = () => { currentPage.value = 1; fetchData() }

const handleStatusChange = async (row, status) => {
  await updatePrintStatus({ id: row.id, status })
  row.status = status
  ElMessage.success('状态已更新')
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除打印订单"${row.orderNo}"吗？`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deletePrint({ id: row.id })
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
