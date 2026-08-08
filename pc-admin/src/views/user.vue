<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="用户管理" subtitle="管理小程序注册用户">
        <template #buttons>
          <DataSourceBadge />
        </template>
      </PageHead>

      <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

      <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table">
        <el-table-column prop="id" label="ID" width="60" />
        <el-table-column label="用户" min-width="180">
          <template #default="{ row }">
            <div class="user-cell">
              <el-avatar :size="36" :src="row.avatar" />
              <div class="user-info">
                <span class="user-name">{{ row.nickname }}</span>
                <span class="user-no">{{ row.studentNo }}</span>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="phone" label="手机号" width="140" />
        <el-table-column prop="college" label="学院" width="130" />
        <el-table-column prop="registerTime" label="注册时间" width="170" />
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 'normal'"
              inline-prompt
              active-text="正常"
              inactive-text="封禁"
              @change="(val) => handleStatusChange(row, val ? 'normal' : 'banned')"
            />
          </template>
        </el-table-column>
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
import DataSourceBadge from '@/components/DataSourceBadge.vue'
import { getUserPage, updateUserStatus, deleteUser } from '@/api/user'

const statusOptions = [
  { label: '正常', value: 'normal' },
  { label: '封禁', value: 'banned' },
]

const searchForm = ref({ nickname: '', phone: '', status: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

const searchFields = computed(() => [
  { prop: 'nickname', label: '昵称', type: 'input', placeholder: '搜索昵称', prefixIcon: Search },
  { prop: 'phone', label: '手机号', type: 'input', placeholder: '搜索手机号' },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getUserPage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
    tableData.value = res.data.list
    total.value = res.data.total
  } finally {
    loading.value = false
  }
}

const handleSearch = () => { currentPage.value = 1; fetchData() }
const handleReset = () => { currentPage.value = 1; fetchData() }

const handleStatusChange = async (row, status) => {
  await updateUserStatus({ id: row.id, status })
  row.status = status
  ElMessage.success(status === 'banned' ? '已封禁该用户' : '已解封该用户')
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除用户"${row.nickname}"吗？此操作不可恢复。`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deleteUser({ id: row.id })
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
.user-cell { display: flex; align-items: center; gap: 10px; }
.user-info { display: flex; flex-direction: column; gap: 2px; }
.user-name { font-size: 14px; font-weight: 500; color: var(--text-1); }
.user-no { font-size: 12px; color: var(--text-3); }
.table-footer { padding: 20px; display: flex; justify-content: flex-end; }
</style>
