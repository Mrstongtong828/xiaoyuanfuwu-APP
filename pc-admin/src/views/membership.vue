<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="会员管理" subtitle="半自动计费：充值审核 / 会员开通 / 免费查询额度管理">
        <template #buttons>
          <DataSourceBadge />
          <el-button :icon="Refresh" @click="handleRefresh">刷新</el-button>
        </template>
      </PageHead>

      <div v-loading="dashboardLoading" class="metrics-strip">
        <div v-for="metric in dashboardMetrics" :key="metric.key" class="metric-item">
          <el-icon class="metric-icon" :class="`is-${metric.tone}`"><component :is="metric.icon" /></el-icon>
          <div>
            <div class="metric-label">{{ metric.label }}</div>
            <div class="metric-value">{{ metric.value }}</div>
          </div>
        </div>
      </div>

      <el-tabs v-model="activeTab" class="page-tabs">
        <!-- ============ 充值审核 ============ -->
        <el-tab-pane label="充值审核" name="orders">
          <TableSearch v-model="orderSearch" :fields="orderSearchFields" @search="handleOrderSearch" @reset="handleOrderSearch" />

          <el-alert class="security-alert" type="info" :closable="false" show-icon>
            <template #title>半自动开通说明</template>
            用户在小程序转账并备注手机号后提交充值审核单；请先在小程序端核对收款账单，再点「通过」为该用户开通/顺延会员，或「拒绝」并填写原因。
          </el-alert>

          <el-table v-loading="orderLoading" :data="orderList" style="width: 100%" class="data-table">
            <el-table-column label="用户" min-width="170">
              <template #default="{ row }">
                <div class="user-cell">
                  <el-avatar :size="34" :src="row.avatarUrl" />
                  <div class="user-info">
                    <span class="user-name">{{ row.nickname }}</span>
                    <span class="user-no">{{ row.orderNo }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="phone" label="备注手机号" width="130" />
            <el-table-column prop="planName" label="套餐" width="120" />
            <el-table-column label="金额" width="90">
              <template #default="{ row }"><span class="amount-text">¥{{ row.amount }}</span></template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="orderStatusType(row.status)" effect="light">{{ orderStatusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="提交时间" width="170">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column prop="adminNote" label="处理说明" min-width="160" show-overflow-tooltip>
              <template #default="{ row }">{{ row.adminNote || '-' }}</template>
            </el-table-column>
            <el-table-column label="操作" width="210" fixed="right">
              <template #default="{ row }">
                <el-button size="small" plain :icon="View" @click="openOrderDetail(row)">详情</el-button>
                <template v-if="row.status === 'pending'">
                  <el-button size="small" type="success" plain :icon="Check" @click="handleApprove(row)">通过</el-button>
                  <el-button size="small" type="danger" plain :icon="Close" @click="handleReject(row)">拒绝</el-button>
                </template>
                <span v-else class="muted-text">已处理</span>
              </template>
            </el-table-column>
          </el-table>

          <div class="table-footer">
            <el-pagination
              v-model:current-page="orderPage"
              v-model:page-size="orderPageSize"
              :page-sizes="[10, 20, 50]"
              :total="orderTotal"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="fetchOrders"
              @size-change="fetchOrders"
            />
          </div>
        </el-tab-pane>

        <!-- ============ 会员用户 ============ -->
        <el-tab-pane label="会员用户" name="users">
          <TableSearch v-model="userSearch" :fields="userSearchFields" @search="handleUserSearch" @reset="handleUserSearch" />

          <el-table v-loading="userLoading" :data="userList" style="width: 100%" class="data-table">
            <el-table-column label="用户" min-width="170">
              <template #default="{ row }">
                <div class="user-cell">
                  <el-avatar :size="34" :src="row.avatarUrl" />
                  <div class="user-info">
                    <span class="user-name">{{ row.nickname }}</span>
                    <span class="user-no">{{ row.studentNo || row._id }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="phone" label="手机号" width="130" />
            <el-table-column label="标准地址 / 手机验证" min-width="200">
              <template #default="{ row }">
                <div class="addr-cell">
                  <span class="addr-text">{{ row.standardAddress || '未填写' }}</span>
                  <el-tag v-if="row.phoneVerified" type="success" effect="plain" size="small">手机已验证</el-tag>
                  <el-tag v-else type="info" effect="plain" size="small">手机未验证</el-tag>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="会员状态" min-width="180">
              <template #default="{ row }">
                <div class="vip-cell">
                  <el-tag :type="membershipStatusType(row.membershipStatus)" effect="light" size="small">
                    {{ membershipStatusText(row.membershipStatus) }}
                  </el-tag>
                  <span v-if="row.vipExpireAt" class="vip-expire">{{ formatDate(row.vipExpireAt) }} 到期</span>
                  <span v-else class="vip-expire muted-text">未开通</span>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="免费查询额度" min-width="170">
              <template #default="{ row }">
                <div class="quota-cell">
                  <span class="quota-text">{{ row.freeQuotaUsed }}/{{ row.freeQuotaTotal }} 次</span>
                  <el-progress
                    :percentage="quotaPercent(row)"
                    :stroke-width="6"
                    :show-text="false"
                    :status="row.freeQuotaUsed >= row.freeQuotaTotal ? 'exception' : ''"
                    class="quota-progress"
                  />
                </div>
              </template>
            </el-table-column>
            <el-table-column label="注册时间" width="170">
              <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="230" fixed="right">
              <template #default="{ row }">
                <el-button size="small" type="primary" plain :icon="Medal" @click="openVipDialog(row, 'grant')">开通</el-button>
                <el-button size="small" plain :icon="Timer" :disabled="!row.vipExpireAt" @click="openVipDialog(row, 'extend')">延长</el-button>
                <el-dropdown trigger="click" @command="(cmd) => handleUserCommand(cmd, row)">
                  <el-button size="small" plain :icon="MoreFilled">更多</el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="revoke" :disabled="!row.vipExpireAt" :icon="CircleClose">取消会员</el-dropdown-item>
                      <el-dropdown-item command="resetQuota" :icon="RefreshLeft">重置免费额度</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </template>
            </el-table-column>
          </el-table>

          <div class="table-footer">
            <el-pagination
              v-model:current-page="userPage"
              v-model:page-size="userPageSize"
              :page-sizes="[10, 20, 50]"
              :total="userTotal"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="fetchUsers"
              @size-change="fetchUsers"
            />
          </div>
        </el-tab-pane>

        <!-- ============ 操作审计 ============ -->
        <el-tab-pane label="操作审计" name="ops">
          <TableSearch v-model="opsSearch" :fields="opsSearchFields" @search="handleOpsSearch" @reset="handleOpsSearch" />
          <el-table v-loading="opsLoading" :data="opsList" style="width: 100%" class="data-table">
            <el-table-column label="会员" min-width="180">
              <template #default="{ row }"><div class="user-cell"><el-avatar :size="34" :src="row.avatarUrl" /><span class="user-name">{{ row.nickname }}</span></div></template>
            </el-table-column>
            <el-table-column label="操作" width="120"><template #default="{ row }"><el-tag :type="opsActionType(row.action)" effect="plain">{{ opsActionText(row.action) }}</el-tag></template></el-table-column>
            <el-table-column prop="planId" label="套餐 ID" width="120"><template #default="{ row }">{{ row.planId || '-' }}</template></el-table-column>
            <el-table-column label="变更天数" width="100"><template #default="{ row }">{{ row.days ? `${row.days} 天` : '-' }}</template></el-table-column>
            <el-table-column prop="note" label="操作说明" min-width="260" show-overflow-tooltip />
            <el-table-column prop="operatorName" label="操作人" min-width="160" show-overflow-tooltip />
            <el-table-column label="操作时间" width="170"><template #default="{ row }">{{ formatTime(row.createdAt) }}</template></el-table-column>
          </el-table>
          <div class="table-footer">
            <el-pagination v-model:current-page="opsPage" v-model:page-size="opsPageSize" :page-sizes="[10, 20, 50]" :total="opsTotal" layout="total, sizes, prev, pager, next, jumper" background @current-change="fetchOps" @size-change="fetchOps" />
          </div>
        </el-tab-pane>

        <!-- ============ 计费配置 ============ -->
        <el-tab-pane label="计费配置" name="config">
          <div v-loading="configLoading" class="config-pane">
            <el-form label-width="120px" class="config-form">
              <el-form-item label="启用会员功能">
                <el-switch v-model="config.enabled" active-text="启用" inactive-text="停用" />
                <span class="form-hint">停用后小程序端将无法提交充值审核</span>
              </el-form-item>

              <el-form-item label="免费查询额度">
                <el-input-number v-model="config.freeQuotaTotal" :min="0" :max="1000" />
                <span class="form-hint">新用户绑定后自动发放的免费查询次数（默认 10）</span>
              </el-form-item>

              <el-form-item label="会员套餐">
                <div class="plan-editor">
                  <div v-for="(plan, index) in config.plans" :key="index" class="plan-row">
                    <el-input v-model="plan.id" placeholder="套餐 ID" style="width: 120px" />
                    <el-input v-model="plan.name" placeholder="套餐名" style="width: 130px" />
                    <el-input v-model="plan.amount" placeholder="金额" style="width: 90px" type="number" />
                    <el-input v-model="plan.days" placeholder="天数" style="width: 90px" type="number" />
                    <el-input v-model="plan.badge" placeholder="角标" style="width: 100px" />
                    <el-input v-model="plan.desc" placeholder="描述" style="width: 180px" />
                    <el-button :icon="Delete" circle plain size="small" @click="removePlan(index)" />
                  </div>
                  <el-button :icon="Plus" plain @click="addPlan">添加套餐</el-button>
                  <span class="form-hint">套餐 ID 以字母开头且不可重复；金额保留 2 位小数，天数须为正整数</span>
                </div>
              </el-form-item>

              <el-form-item label="收款码 / 客服码">
                <el-input v-model="config.qrCodeUrl" placeholder="https:// 或 cloud:// 图片地址" />
                <span class="form-hint">小程序会员中心展示的收款码或客服企业微信二维码</span>
              </el-form-item>

              <el-form-item label="客服说明">
                <el-input v-model="config.contactText" type="textarea" :rows="2" placeholder="如：客服微信 xxx，转账后请备注手机号" maxlength="500" show-word-limit />
              </el-form-item>

              <el-form-item label="开通提示">
                <el-input v-model="config.notice" type="textarea" :rows="2" placeholder="如：人工核对通常 24 小时内完成" maxlength="500" show-word-limit />
              </el-form-item>

              <el-form-item>
                <el-button type="primary" :icon="Check" :loading="configSaving" @click="handleSaveConfig">保存配置</el-button>
              </el-form-item>
            </el-form>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 开通 / 延长会员弹窗 -->
    <el-dialog v-model="vipDialog.visible" :title="vipDialogTitle" width="480px" @closed="resetVipDialog">
      <el-form label-width="90px">
        <el-form-item label="用户">
          <span>{{ vipDialog.nickname }}</span>
        </el-form-item>
        <el-form-item label="开通方式">
          <el-radio-group v-model="vipDialog.planId">
            <el-radio v-for="plan in config.plans" :key="plan.id" :value="plan.id">
              {{ plan.name }}（¥{{ plan.amount }} / {{ plan.days }} 天）
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="自定义天数">
          <el-input-number v-model="vipDialog.days" :min="0" :max="3650" placeholder="0 表示使用套餐天数" />
          <span class="form-hint">填 0 则按所选套餐天数开通</span>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="vipDialog.note" placeholder="选填" maxlength="200" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="vipDialog.visible = false">取消</el-button>
        <el-button type="primary" :loading="vipDialog.submitting" @click="submitVip">确定</el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="orderDetail.visible" title="充值审核详情" size="440px">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="订单号">{{ orderDetail.row.orderNo }}</el-descriptions-item>
        <el-descriptions-item label="用户">{{ orderDetail.row.nickname }}</el-descriptions-item>
        <el-descriptions-item label="备注手机号">{{ orderDetail.row.phone }}</el-descriptions-item>
        <el-descriptions-item label="套餐">{{ orderDetail.row.planName }}（{{ orderDetail.row.days }} 天）</el-descriptions-item>
        <el-descriptions-item label="金额">¥{{ orderDetail.row.amount }}</el-descriptions-item>
        <el-descriptions-item label="用户备注">{{ orderDetail.row.remark || '-' }}</el-descriptions-item>
        <el-descriptions-item label="提交时间">{{ formatTime(orderDetail.row.createdAt) }}</el-descriptions-item>
        <el-descriptions-item label="处理状态">{{ orderStatusText(orderDetail.row.status) }}</el-descriptions-item>
        <el-descriptions-item label="处理说明">{{ orderDetail.row.adminNote || '-' }}</el-descriptions-item>
        <el-descriptions-item label="处理时间">{{ formatTime(orderDetail.row.reviewedAt) || '-' }}</el-descriptions-item>
      </el-descriptions>
    </el-drawer>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  Refresh, Check, Close, Plus, Delete, Medal, Timer, MoreFilled, CircleClose, RefreshLeft,
  UserFilled, WarningFilled, Money, Tickets, View,
} from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHead from '@/components/PageHead.vue'
import TableSearch from '@/components/TableSearch.vue'
import DataSourceBadge from '@/components/DataSourceBadge.vue'
import {
  getMembershipConfig,
  getMembershipDashboard,
  getOrderPage,
  approveOrder,
  rejectOrder,
  getUserMemberPage,
  getMembershipOpsPage,
  setUserVip,
  resetUserQuota,
  saveMembershipConfig,
} from '@/api/membership'

// ---------- 工具 ----------

function parseDate(value) {
  if (!value) return null
  const t = value && value.$date ? new Date(value.$date) : new Date(value)
  return isNaN(t.getTime()) ? null : t
}

function formatTime(value) {
  const t = parseDate(value)
  if (!t) return value ? String(value) : ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
}

function formatDate(value) {
  const t = parseDate(value)
  if (!t) return value ? String(value) : ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}

const orderStatusMap = { pending: ['warning', '待审核'], approved: ['success', '已开通'], rejected: ['danger', '已拒绝'] }
const orderStatusType = (s) => (orderStatusMap[s] ? orderStatusMap[s][0] : 'info')
const orderStatusText = (s) => (orderStatusMap[s] ? orderStatusMap[s][1] : s)
const membershipStatusMap = {
  active: ['success', '有效会员'], expiring30: ['warning', '30 天内到期'],
  expiring7: ['danger', '7 天内到期'], expired: ['danger', '已过期'], none: ['info', '普通用户'],
}
const membershipStatusType = (s) => (membershipStatusMap[s] || membershipStatusMap.none)[0]
const membershipStatusText = (s) => (membershipStatusMap[s] || membershipStatusMap.none)[1]
const opsActionMap = {
  orderApprove: ['success', '审核通过'], orderReject: ['danger', '审核拒绝'], grant: ['success', '手动开通'],
  extend: ['warning', '延长会员'], revoke: ['danger', '取消会员'], resetQuota: ['info', '重置额度'],
}
const opsActionType = (s) => (opsActionMap[s] || ['info'])[0]
const opsActionText = (s) => (opsActionMap[s] || ['info', s || '未知操作'])[1]

// ---------- 经营概览 ----------
const dashboard = ref({ activeMembers: 0, expiredMembers: 0, expiring30: 0, pendingOrders: 0, revenue: 0 })
const dashboardLoading = ref(false)
const dashboardMetrics = computed(() => [
  { key: 'active', label: '有效会员', value: dashboard.value.activeMembers, icon: UserFilled, tone: 'success' },
  { key: 'pending', label: '待审核订单', value: dashboard.value.pendingOrders, icon: Tickets, tone: 'warning' },
  { key: 'expiring', label: '30 天内到期', value: dashboard.value.expiring30, icon: Timer, tone: 'warning' },
  { key: 'expired', label: '已过期会员', value: dashboard.value.expiredMembers, icon: WarningFilled, tone: 'danger' },
  { key: 'revenue', label: '累计实收', value: `¥${Number(dashboard.value.revenue || 0).toFixed(2)}`, icon: Money, tone: 'primary' },
])
async function fetchDashboard() {
  dashboardLoading.value = true
  try {
    const res = await getMembershipDashboard()
    dashboard.value = { ...dashboard.value, ...(res.data || {}) }
  } finally { dashboardLoading.value = false }
}

// ---------- Tab / 搜索 ----------

const activeTab = ref('orders')

const orderSearch = ref({ keyword: '', status: '' })
const orderSearchFields = computed(() => [
  { prop: 'keyword', label: '关键词', type: 'input', placeholder: '单号 / 手机号 / 昵称' },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: [
    { label: '待审核', value: 'pending' },
    { label: '已开通', value: 'approved' },
    { label: '已拒绝', value: 'rejected' },
  ] },
])

const userSearch = ref({ keyword: '', isVip: '', expiryStatus: '', status: '' })
const userSearchFields = computed(() => [
  { prop: 'keyword', label: '关键词', type: 'input', placeholder: '昵称 / 手机号 / 学号' },
  { prop: 'isVip', label: '会员状态', type: 'select', placeholder: '全部', options: [
    { label: '会员', value: 'true' },
    { label: '非会员', value: 'false' },
  ] },
  { prop: 'expiryStatus', label: '到期状态', type: 'select', placeholder: '全部', options: [
    { label: '有效会员', value: 'active' },
    { label: '7 天内到期', value: 'expiring7' },
    { label: '8-30 天内到期', value: 'expiring30' },
    { label: '已过期', value: 'expired' },
  ] },
  { prop: 'status', label: '账号状态', type: 'select', placeholder: '全部', options: [
    { label: '正常', value: 'normal' },
    { label: '封禁', value: 'banned' },
  ] },
])

// ---------- 充值审核 ----------

const orderList = ref([])
const orderTotal = ref(0)
const orderPage = ref(1)
const orderPageSize = ref(10)
const orderLoading = ref(false)

async function fetchOrders() {
  orderLoading.value = true
  try {
    const res = await getOrderPage({
      page: orderPage.value,
      pageSize: orderPageSize.value,
      ...orderSearch.value,
    })
    orderList.value = res.data.list
    orderTotal.value = res.data.total
  } finally {
    orderLoading.value = false
  }
}

const handleOrderSearch = () => { orderPage.value = 1; fetchOrders() }
const orderDetail = ref({ visible: false, row: {} })
function openOrderDetail(row) { orderDetail.value = { visible: true, row } }

async function handleApprove(row) {
  try {
    await ElMessageBox.confirm(
      `确认通过充值单「${row.orderNo}」（${row.planName} ¥${row.amount}）并为用户「${row.nickname}」开通/顺延会员？`,
      '通过充值审核',
      { confirmButtonText: '确认开通', cancelButtonText: '取消', type: 'warning' }
    )
  } catch (_) {
    return
  }
  const res = await approveOrder({ id: row._id })
  ElMessage.success(res.message || '已通过充值单')
  fetchOrders()
  fetchDashboard()
}

async function handleReject(row) {
  let adminNote = ''
  try {
    const { value } = await ElMessageBox.prompt(
      `确认拒绝充值单「${row.orderNo}」？可填写原因（用户端可见）。`,
      '拒绝充值审核',
      {
        confirmButtonText: '确认拒绝', cancelButtonText: '取消', type: 'warning', inputPlaceholder: '如：未查询到对应转账记录',
        inputValidator: (value) => String(value || '').trim() ? true : '请填写拒绝原因',
      }
    )
    adminNote = String(value || '').trim()
  } catch (_) {
    return
  }
  const res = await rejectOrder({ id: row._id, adminNote })
  ElMessage.success(res.message || '已拒绝该充值单')
  fetchOrders()
  fetchDashboard()
}

// ---------- 会员用户 ----------

const userList = ref([])
const userTotal = ref(0)
const userPage = ref(1)
const userPageSize = ref(10)
const userLoading = ref(false)

async function fetchUsers() {
  userLoading.value = true
  try {
    const res = await getUserMemberPage({
      page: userPage.value,
      pageSize: userPageSize.value,
      ...userSearch.value,
    })
    userList.value = res.data.list
    userTotal.value = res.data.total
  } finally {
    userLoading.value = false
  }
}

const handleUserSearch = () => { userPage.value = 1; fetchUsers() }

const quotaPercent = (row) => {
  const total = Number(row.freeQuotaTotal) || 0
  const used = Number(row.freeQuotaUsed) || 0
  if (!total) return 0
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)))
}

// ---------- 操作审计 ----------
const opsSearch = ref({ keyword: '', action: '' })
const opsSearchFields = computed(() => [
  { prop: 'keyword', label: '关键词', type: 'input', placeholder: '会员 / 操作人 / 说明' },
  { prop: 'action', label: '操作类型', type: 'select', placeholder: '全部操作', options: [
    { label: '审核通过', value: 'orderApprove' }, { label: '审核拒绝', value: 'orderReject' },
    { label: '手动开通', value: 'grant' }, { label: '延长会员', value: 'extend' },
    { label: '取消会员', value: 'revoke' }, { label: '重置额度', value: 'resetQuota' },
  ] },
])
const opsList = ref([])
const opsTotal = ref(0)
const opsPage = ref(1)
const opsPageSize = ref(10)
const opsLoading = ref(false)
async function fetchOps() {
  opsLoading.value = true
  try {
    const res = await getMembershipOpsPage({ page: opsPage.value, pageSize: opsPageSize.value, ...opsSearch.value })
    opsList.value = res.data.list
    opsTotal.value = res.data.total
  } finally { opsLoading.value = false }
}
const handleOpsSearch = () => { opsPage.value = 1; fetchOps() }

// 开通 / 延长弹窗
const vipDialog = ref({
  visible: false,
  mode: 'grant',
  userId: '',
  nickname: '',
  planId: '',
  days: 0,
  note: '',
  submitting: false,
})
const vipDialogTitle = computed(() => vipDialog.value.mode === 'extend' ? '延长会员有效期' : '开通会员')

function openVipDialog(row, mode) {
  const firstPlan = config.value.plans[0]
  vipDialog.value = {
    visible: true,
    mode,
    userId: row._id,
    nickname: row.nickname,
    planId: firstPlan ? firstPlan.id : '',
    days: 0,
    note: '',
    submitting: false,
  }
}

function resetVipDialog() {
  vipDialog.value.visible = false
}

async function submitVip() {
  const dialog = vipDialog.value
  const planId = dialog.planId
  const days = Number(dialog.days) || 0
  if (!planId && days <= 0) {
    ElMessage.warning('请选择套餐或填写自定义天数')
    return
  }
  dialog.submitting = true
  try {
    const res = await setUserVip({
      userId: dialog.userId,
      action: dialog.mode,
      planId: planId || undefined,
      days: days > 0 ? days : undefined,
      note: dialog.note,
    })
    ElMessage.success(res.message || '会员已更新')
    dialog.visible = false
    fetchUsers()
    fetchDashboard()
    fetchOps()
  } catch (err) {
    ElMessage.error(err.message || '操作失败')
  } finally {
    dialog.submitting = false
  }
}

async function handleUserCommand(command, row) {
  if (command === 'revoke') {
    try {
      await ElMessageBox.confirm(`确认取消用户「${row.nickname}」的会员资格？`, '取消会员', {
        confirmButtonText: '确认取消', cancelButtonText: '取消', type: 'warning',
      })
    } catch (_) {
      return
    }
    const res = await setUserVip({ userId: row._id, action: 'revoke' })
    ElMessage.success(res.message || '已取消会员')
    fetchUsers()
    fetchDashboard()
    fetchOps()
    return
  }
  if (command === 'resetQuota') {
    try {
      await ElMessageBox.confirm(`确认重置用户「${row.nickname}」的免费查询额度（已用归零）？`, '重置免费额度', {
        confirmButtonText: '确认重置', cancelButtonText: '取消', type: 'warning',
      })
    } catch (_) {
      return
    }
    const res = await resetUserQuota({ userId: row._id, used: 0 })
    ElMessage.success(res.message || '免费额度已重置')
    fetchUsers()
    fetchOps()
  }
}

// ---------- 计费配置 ----------

const config = ref({ plans: [], freeQuotaTotal: 10, qrCodeUrl: '', contactText: '', notice: '', enabled: true })
const configLoading = ref(false)
const configSaving = ref(false)

async function fetchConfig() {
  configLoading.value = true
  try {
    const res = await getMembershipConfig()
    const data = res.data || {}
    config.value = {
      plans: (data.plans || []).map((p) => ({ ...p })),
      freeQuotaTotal: Number.isFinite(Number(data.freeQuotaTotal)) ? Number(data.freeQuotaTotal) : 10,
      qrCodeUrl: data.qrCodeUrl || '',
      contactText: data.contactText || '',
      notice: data.notice || '',
      enabled: data.enabled !== false,
    }
  } finally {
    configLoading.value = false
  }
}

function addPlan() {
  const used = new Set(config.value.plans.map((plan) => plan.id))
  let index = config.value.plans.length + 1
  while (used.has(`plan_${index}`)) index += 1
  config.value.plans.push({ id: `plan_${index}`, name: '', amount: 0, days: 365, badge: '', desc: '' })
}

function removePlan(index) {
  config.value.plans.splice(index, 1)
}

async function handleSaveConfig() {
  const plans = config.value.plans
    .map((p) => ({
      id: String(p.id || '').trim(),
      name: String(p.name || '').trim(),
      amount: Number(p.amount) || 0,
      days: Math.floor(Number(p.days) || 0),
      badge: String(p.badge || '').trim(),
      desc: String(p.desc || '').trim(),
    }))
  if (!plans.length || plans.some((plan) => !plan.name)) {
    ElMessage.warning('请至少保留一个套餐，并填写完整的套餐名称')
    return
  }
  if (plans.some((plan) => !/^[a-zA-Z][a-zA-Z0-9_-]{1,31}$/.test(plan.id))) {
    ElMessage.warning('套餐 ID 需以字母开头，仅包含字母、数字、下划线或短横线')
    return
  }
  if (new Set(plans.map((plan) => plan.id)).size !== plans.length) {
    ElMessage.warning('套餐 ID 不可重复')
    return
  }
  if (plans.some((plan) => plan.amount < 0 || !Number.isInteger(plan.days) || plan.days <= 0)) {
    ElMessage.warning('套餐金额不能为负数，天数须为正整数')
    return
  }
  const qrCodeUrl = String(config.value.qrCodeUrl || '').trim()
  if (qrCodeUrl && !qrCodeUrl.startsWith('https://') && !qrCodeUrl.startsWith('cloud://')) {
    ElMessage.warning('收款码地址仅支持 https:// 或 cloud://')
    return
  }
  configSaving.value = true
  try {
    const res = await saveMembershipConfig({
      plans,
      freeQuotaTotal: Number(config.value.freeQuotaTotal) || 0,
      qrCodeUrl,
      contactText: config.value.contactText,
      notice: config.value.notice,
      enabled: config.value.enabled,
    })
    ElMessage.success(res.message || '计费配置已保存')
    fetchConfig()
  } catch (err) {
    ElMessage.error(err.message || '保存失败')
  } finally {
    configSaving.value = false
  }
}

// ---------- 生命周期 ----------

function handleRefresh() {
  fetchDashboard()
  if (activeTab.value === 'orders') fetchOrders()
  else if (activeTab.value === 'users') fetchUsers()
  else if (activeTab.value === 'ops') fetchOps()
  else fetchConfig()
}

onMounted(() => {
  fetchOrders()
  fetchUsers()
  fetchDashboard()
  fetchOps()
  fetchConfig()
})
</script>

<style lang="scss" scoped>
.page-content { padding: 24px; }
.table-container { background: var(--surface-2); border-radius: 8px; box-shadow: var(--shadow-soft); overflow: hidden; }

.page-tabs { min-width: 0; padding: 0 8px; }

.metrics-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(150px, 1fr));
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--surface-muted);
}
.metric-item {
  min-height: 86px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  border-right: 1px solid var(--line);
}
.metric-item:last-child { border-right: 0; }
.metric-icon {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 8px;
  background: #e8eef9;
  color: #2563eb;
  font-size: 18px;
}
.metric-icon.is-success { color: #15803d; background: #e8f6ed; }
.metric-icon.is-warning { color: #b45309; background: #fff4df; }
.metric-icon.is-danger { color: #b91c1c; background: #fdecec; }
.metric-label { color: var(--text-3); font-size: 12px; line-height: 18px; }
.metric-value { color: var(--text-1); font-size: 22px; line-height: 30px; font-weight: 650; font-variant-numeric: tabular-nums; }

.security-alert { margin: 8px 20px 4px; }

.data-table :deep(.el-table__header-wrapper th) { background: var(--surface-muted); color: var(--text-2); font-weight: 600; }

.user-cell { display: flex; align-items: center; gap: 10px; }
.user-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.user-name { font-size: 14px; font-weight: 500; color: var(--text-1); }
.user-no { font-size: 12px; color: var(--text-3); }

.amount-text { font-weight: 600; color: #e8590c; }
.muted-text { color: var(--text-3); font-size: 12px; }

.addr-cell { display: flex; align-items: center; gap: 8px; }
.addr-text { font-size: 13px; color: var(--text-2); }
.vip-cell { display: flex; align-items: center; gap: 8px; }
.vip-expire { font-size: 12px; color: var(--text-3); }

.quota-cell { display: flex; flex-direction: column; gap: 4px; padding-right: 12px; }
.quota-text { font-size: 12px; color: var(--text-2); }
.quota-progress { width: 100%; }

.table-footer { padding: 20px; display: flex; justify-content: flex-end; }

.config-pane { padding: 24px; }
.config-form { max-width: 760px; }
.form-hint { margin-left: 12px; font-size: 12px; color: var(--text-3); }

.plan-editor { display: flex; flex-direction: column; gap: 10px; width: 100%; }
.plan-row { display: flex; align-items: center; gap: 8px; }

@media (max-width: 1180px) {
  .metrics-strip { grid-template-columns: repeat(3, minmax(150px, 1fr)); }
  .metric-item:nth-child(3) { border-right: 0; }
  .metric-item:nth-child(n + 4) { border-top: 1px solid var(--line); }
}

@media (max-width: 760px) {
  .page-content { padding: 12px; }
  .metrics-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric-item { min-height: 74px; padding: 12px; }
  .metric-item:nth-child(3) { border-right: 1px solid var(--line); }
  .metric-item:nth-child(even) { border-right: 0; }
  .metric-item:nth-child(n + 3) { border-top: 1px solid var(--line); }
  .plan-row { align-items: stretch; flex-wrap: wrap; }
  .form-hint { display: block; margin: 6px 0 0; }
}
</style>
