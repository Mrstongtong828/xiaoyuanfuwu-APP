<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="取件码查询" subtitle="管理菜鸟驿站取件码数据，支持 Excel 批量导入与批次管理">
        <template #buttons>
          <DataSourceBadge />
          <el-button type="primary" :icon="Plus" @click="handleOpenCreate">新增</el-button>
          <el-button type="warning" :icon="RefreshRight" @click="handleSyncOpen">同步包裹信息</el-button>
          <el-button type="success" :icon="Upload" @click="importDialogVisible = true">导入 Excel</el-button>
          <el-button :icon="Refresh" @click="handleRefresh">刷新</el-button>
        </template>
      </PageHead>

      <el-tabs v-model="activeTab" class="page-tabs">
        <!-- ============ 取件记录管理 ============ -->
        <el-tab-pane label="取件记录" name="records">
          <TableSearch v-model="searchForm" :fields="searchFields" @search="handleSearch" @reset="handleReset" />

          <el-alert class="security-alert" type="warning" :closable="false" show-icon>
            <template #title>安全提示</template>
            手机号在列表中默认脱敏显示；小程序端以“运单号后4位”查询（需先导入驿站表格）；小程序端“删除结果”只会清除当前设备上的查询结果，不会删除云端取件记录。
          </el-alert>

          <div class="table-toolbar">
            <el-button type="danger" plain :icon="Delete" :disabled="!selectedRows.length" :loading="deletingBatch" @click="handleBatchDelete">
              批量删除{{ selectedRows.length ? '(' + selectedRows.length + ')' : '' }}
            </el-button>
            <span v-if="selectedRows.length" class="table-toolbar-tip">已选 {{ selectedRows.length }} 条记录，删除后不可恢复</span>
            <el-popover placement="bottom-end" :width="280" trigger="click">
              <template #reference>
                <el-button :icon="Setting" class="column-toggle-btn">显示列</el-button>
              </template>
              <div class="column-setting">
                <div class="column-setting-header">
                  <el-checkbox :model-value="allColumnsVisible" @change="handleToggleAllColumns">全选</el-checkbox>
                  <el-button link type="primary" size="small" @click="handleResetColumns">恢复默认</el-button>
                </div>
                <el-checkbox-group v-model="visibleColumnList">
                  <el-checkbox v-for="column in columnOptions" :key="column.key" :value="column.key">
                    {{ column.label }}
                  </el-checkbox>
                </el-checkbox-group>
              </div>
            </el-popover>
          </div>

          <el-table v-loading="loading" :data="tableData" style="width: 100%" class="data-table" @selection-change="handleSelectionChange">
            <el-table-column type="selection" width="48" />
            <el-table-column v-if="visibleColumns.pickupCode" prop="pickupCode" label="取件码" width="140">
              <template #default="{ row }"><span class="code-text">{{ row.pickupCode }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.recipientName" prop="recipientName" label="姓名" width="100">
              <template #default="{ row }">{{ row.recipientName || '-' }}</template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.phone" prop="phone" label="手机号" width="140">
              <template #default="{ row }">
                <span class="masked-phone" :title="`完整手机号：${row.phone}`">{{ maskPhone(row.phone) }}</span>
              </template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.mailNoSuffix" label="运单号尾号" width="110">
              <template #default="{ row }">
                <el-tag effect="plain" size="small">{{ row.mailNoSuffix || (row.mailNo ? row.mailNo.slice(-4) : '-') }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.mailNo" prop="mailNo" label="运单号" min-width="170">
              <template #default="{ row }"><span class="batch-text">{{ row.mailNo || '-' }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.shelfNo" prop="shelfNo" label="货架号" width="90">
              <template #default="{ row }"><span class="batch-text">{{ row.shelfNo || '-' }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.expressCompany" prop="expressCompany" label="物流公司" width="120">
              <template #default="{ row }">{{ row.expressCompany || '-' }}</template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.packageStatus" prop="packageStatus" label="包裹状态" min-width="190">
              <template #default="{ row }">{{ row.packageStatus || '-' }}</template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.inboundTime" prop="inboundTime" label="入库时间" width="180">
              <template #default="{ row }"><span class="batch-text">{{ formatTime(row.inboundTime) }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.isPresaleDownstream" prop="isPresaleDownstream" label="是否预售下沉" width="120" align="center">
              <template #default="{ row }">
                <el-tag v-if="row.isPresaleDownstream === true" type="success" effect="plain" size="small">是</el-tag>
                <el-tag v-else-if="row.isPresaleDownstream === false" type="info" effect="plain" size="small">否</el-tag>
                <span v-else>-</span>
              </template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.source" prop="source" label="来源" width="90">
              <template #default="{ row }">
                <el-tag v-if="row.source === 'cainiao'" type="primary" effect="plain" size="small">菜鸟</el-tag>
                <el-tag v-else effect="plain" size="small">导入</el-tag>
              </template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.batchId" prop="batchId" label="批次" width="180">
              <template #default="{ row }"><span class="batch-text">{{ row.batchId }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.status" label="取件状态" width="100">
              <template #default="{ row }">
                <el-tag
                  :type="row.status === 'picked' ? 'success' : 'warning'"
                  effect="light"
                  :title="row.pickupTime ? '取件时间：' + formatTime(row.pickupTime) : ''"
                >
                  {{ row.status === 'picked' ? '已取件' : '待取件' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.createTime" prop="createTime" label="导入时间" width="180">
              <template #default="{ row }"><span class="batch-text">{{ formatTime(row.createTime) }}</span></template>
            </el-table-column>
            <el-table-column v-if="visibleColumns.actions" label="操作" width="170" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="row.status !== 'picked'"
                  size="small"
                  type="primary"
                  plain
                  :icon="Check"
                  :loading="confirmingId === row._id"
                  :disabled="!!confirmingId && confirmingId !== row._id"
                  @click="handleConfirmPickup(row)"
                >确认取件</el-button>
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
        </el-tab-pane>

        <!-- ============ 批次管理 ============ -->
        <el-tab-pane label="批次管理" name="batches">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
            <template #title>批次说明</template>
            每次 Excel 导入会生成一个独立批次，可在此查看每个批次的统计信息，并支持一键清空整个批次。
          </el-alert>

          <div class="table-toolbar">
            <el-button type="danger" plain :icon="Delete" :disabled="!selectedBatches.length" :loading="batchClearing" @click="handleBatchClear">
              批量清空批次{{ selectedBatches.length ? '(' + selectedBatches.length + ')' : '' }}
            </el-button>
            <span v-if="selectedBatches.length" class="table-toolbar-tip">已选 {{ selectedBatches.length }} 个批次，将删除其下全部记录</span>
          </div>

          <el-table v-loading="batchLoading" :data="batchList" style="width: 100%" class="data-table" @selection-change="handleBatchSelectionChange">
            <el-table-column type="selection" width="48" />
            <el-table-column prop="_id" label="批次 ID" min-width="220">
              <template #default="{ row }"><span class="batch-text">{{ row._id }}</span></template>
            </el-table-column>
            <el-table-column prop="count" label="总记录数" width="110" align="center">
              <template #default="{ row }"><el-tag size="large">{{ row.count }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="pendingCount" label="待取件" width="110" align="center">
              <template #default="{ row }"><el-tag type="warning" effect="light">{{ row.pendingCount }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="pickedCount" label="已取件" width="110" align="center">
              <template #default="{ row }"><el-tag type="success" effect="light">{{ row.pickedCount }}</el-tag></template>
            </el-table-column>
            <el-table-column label="取件进度" width="180">
              <template #default="{ row }">
                <el-progress
                  :percentage="row.count ? Math.round((row.pickedCount / row.count) * 100) : 0"
                  :color="row.count === row.pickedCount ? '#67c23a' : '#fa541c'"
                />
              </template>
            </el-table-column>
            <el-table-column prop="latestTime" label="最新导入时间" width="200">
              <template #default="{ row }"><span class="batch-text">{{ formatTime(row.latestTime) }}</span></template>
            </el-table-column>
            <el-table-column label="操作" width="220" fixed="right">
              <template #default="{ row }">
                <el-button size="small" :icon="Search" @click="handleFilterByBatch(row._id)">查看记录</el-button>
                <el-button size="small" type="danger" :icon="Delete" @click="handleClearBatch(row)">清空批次</el-button>
              </template>
            </el-table-column>
          </el-table>

          <div v-if="!batchLoading && batchList.length === 0" class="empty-tip">
            <el-empty description="暂无批次数据，请先导入 Excel" />
          </div>
        </el-tab-pane>
        <!-- ============ 菜鸟驿站开放平台对接 ============ -->
        <el-tab-pane label="菜鸟对接" name="cainiao">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
            <template #title>对接说明</template>
            <div class="format-hint">
              <div>1. 驿站老板用其<strong>驿站主账号</strong>（菜鸟/淘宝账号，不支持子账号）授权你的开放平台应用，获取授权 Token（有效期约 1 年，到期需重新授权）。</div>
              <div>2. 将 AppKey / AppSecret / 授权 Token / 驿站 ID 填入下方并保存启用。</div>
              <div>3. 小程序端按手机尾号查询时，本地无数据会自动实时调用菜鸟接口并回写缓存；后台“取件记录”中来源为“菜鸟”的记录即为实时数据。</div>
              <div>4. 密钥仅保存在云函数环境变量或云数据库（仅管理员可读写），不会下发到小程序端。</div>
            </div>
          </el-alert>

          <el-form :model="cainiaoForm" label-width="150px" style="max-width: 680px">
            <el-form-item label="AppKey">
              <el-input v-model="cainiaoForm.appKey" :placeholder="cainiaoPlaceholders.appKey || '菜鸟开放平台应用 AppKey'" show-password autocomplete="off" />
            </el-form-item>
            <el-form-item label="AppSecret">
              <el-input v-model="cainiaoForm.appSecret" :placeholder="cainiaoPlaceholders.appSecret || '应用 AppSecret'" show-password autocomplete="off" />
            </el-form-item>
            <el-form-item label="授权 Token">
              <el-input v-model="cainiaoForm.session" :placeholder="cainiaoPlaceholders.session || '驿站主账号授权后生成的 Token'" show-password autocomplete="off" />
            </el-form-item>
            <el-form-item label="驿站 ID">
              <el-input v-model="cainiaoForm.stationId" placeholder="驿站 ID（数字）" />
            </el-form-item>
            <el-form-item label="启用对接">
              <el-switch v-model="cainiaoForm.enabled" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="cainiaoSaving" @click="handleSaveCainiao">保存配置</el-button>
              <el-button :loading="cainiaoTesting" @click="handleTestCainiao">测试连接</el-button>
              <el-button :loading="cainiaoCleaning" @click="handleCleanCainiaoCache">清理过期缓存</el-button>
              <el-button :loading="notifyTesting" @click="handleTestNotify">测试通知</el-button>
              <el-button @click="loadCainiaoConfig">重新读取</el-button>
            </el-form-item>
          </el-form>

          <el-alert
            v-if="cainiaoConfigInfo"
            :type="cainiaoConfigInfo.configured ? 'success' : 'warning'"
            :closable="false"
            show-icon
            style="margin-bottom: 16px"
          >
            <template #title>{{ cainiaoConfigInfo.configured ? '当前已启用菜鸟对接' : '当前未启用菜鸟对接' }}</template>
            <div class="format-hint">
              <div>配置来源：{{ configSourceLabel(cainiaoConfigInfo.source) }}</div>
              <div v-if="cainiaoConfigInfo.appKey">AppKey：{{ cainiaoConfigInfo.appKey }}　授权 Token：{{ cainiaoConfigInfo.session }}　驿站 ID：{{ cainiaoConfigInfo.stationId }}</div>
              <div>本地缓存有效期：{{ Math.round(cainiaoConfigInfo.cacheTtlMs / 1000) }} 秒</div>
            </div>
          </el-alert>

          <el-alert v-if="cainiaoTestResult" :type="cainiaoTestResult.ok ? 'success' : 'error'" :closable="false" show-icon style="margin-bottom: 16px">
            <template #title>测试结果（{{ stageLabel(cainiaoTestResult.stage) }}）</template>
            {{ cainiaoTestResult.message }}
          </el-alert>

          <el-divider content-position="left">实时查询测试</el-divider>
          <div class="cainiao-query-row">
            <el-select
              v-model="cainiaoQueryAccountId"
              class="cainiao-query-account"
              placeholder="选择菜鸟账号"
              :disabled="cainiaoQueryLoading"
            >
              <el-option
                v-for="account in cainiaoQueryAccounts"
                :key="account.id"
                :label="account.name"
                :value="account.id"
              />
            </el-select>
            <el-input
              v-model="cainiaoQueryKeyword"
              class="cainiao-query-input"
              placeholder="输入手机号后 4 位或运单号"
              clearable
              @keyup.enter="handleCainiaoQuery"
            />
            <el-button type="primary" :loading="cainiaoQueryLoading" @click="handleCainiaoQuery">查询</el-button>
            <span v-if="cainiaoQuerySource" class="batch-text">数据来源：{{ cainiaoQuerySource }}</span>
          </div>

          <el-table
            v-if="cainiaoQueryList.length"
            v-loading="cainiaoQueryLoading"
            :data="cainiaoQueryList"
            size="small"
            border
            style="margin-top: 12px"
          >
            <el-table-column prop="accountName" label="菜鸟账号" width="130" />
            <el-table-column prop="recipientName" label="姓名" width="120" />
            <el-table-column prop="phone" label="手机号" width="140">
              <template #default="{ row }"><span class="masked-phone" :title="row.phone">{{ maskPhone(row.phone) }}</span></template>
            </el-table-column>
            <el-table-column prop="pickupCode" label="取件码" width="150">
              <template #default="{ row }"><span class="code-text">{{ row.pickupCode }}</span></template>
            </el-table-column>
            <el-table-column prop="expressCompany" label="快递公司" />
            <el-table-column prop="lockerLocation" label="柜位/位置" />
            <el-table-column prop="mailNo" label="运单号" min-width="160">
              <template #default="{ row }"><span class="batch-text">{{ row.mailNo || '-' }}</span></template>
            </el-table-column>
            <el-table-column label="Excel 关联" width="110">
              <template #default="{ row }">
                <el-tag v-if="row.excelMatchStatus === 'matched'" type="success" effect="plain" size="small">已合并</el-tag>
                <el-tag v-else-if="row.excelMatchStatus === 'ambiguous'" type="warning" effect="plain" size="small">运单号冲突</el-tag>
                <el-tag v-else type="info" effect="plain" size="small">实时数据</el-tag>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-else-if="cainiaoQueried && !cainiaoQueryLoading" description="未查询到待取件包裹" />

          <el-divider content-position="left">清理记录（监控）</el-divider>
          <div class="cainiao-query-row">
            <el-button :icon="Refresh" :loading="cleanLogsLoading" @click="loadCleanLogs">刷新</el-button>
            <span class="batch-text">共 {{ cleanLogsTotal }} 条记录（最近 10 条）</span>
          </div>
          <el-table v-loading="cleanLogsLoading" :data="cleanLogs" size="small" border style="margin-top: 12px">
            <el-table-column prop="createTime" label="执行时间" width="180">
              <template #default="{ row }"><span class="batch-text">{{ formatTime(row.createTime) }}</span></template>
            </el-table-column>
            <el-table-column prop="trigger" label="触发方式" width="100">
              <template #default="{ row }">
                <el-tag :type="row.trigger === 'timer' ? 'primary' : 'warning'" effect="plain" size="small">
                  {{ row.trigger === 'timer' ? '定时' : '手动' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="removedTotal" label="删除条数" width="100" align="center">
              <template #default="{ row }">
                <el-tag size="small" :type="row.removedTotal > 0 ? 'danger' : 'info'">{{ row.removedTotal }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="durationMs" label="耗时(ms)" width="110" align="center">
              <template #default="{ row }"><span class="batch-text">{{ row.durationMs ?? '-' }}</span></template>
            </el-table-column>
            <el-table-column label="结果">
              <template #default="{ row }">
                <el-tag :type="row.success ? 'success' : 'error'" effect="light" size="small">{{ row.success ? '成功' : '失败' }}</el-tag>
                <span class="batch-text" style="margin-left: 8px">{{ row.message }}</span>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!cleanLogsLoading && cleanLogs.length === 0" description="暂无清理记录（定时任务执行后或手动清理后出现）" :image-size="80" />
        </el-tab-pane>

        <!-- ============ 取件码规则（必出取件码引擎） ============ -->
        <el-tab-pane label="取件规则" name="rules">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
            <template #title>查询到包裹但平台未返回取件码时，按已启用的规则推导（货架号 + 运单号后4位），小程序结果会标注“规则推导”。</template>
          </el-alert>
          <div class="table-toolbar">
            <el-button type="primary" :icon="Plus" @click="openRuleDialog()">新增规则</el-button>
          </div>
          <el-table v-loading="rulesLoading" :data="rulesList" style="width: 100%" class="data-table">
            <el-table-column prop="name" label="规则名称" min-width="160" />
            <el-table-column label="表达式" width="240">
              <template #default="{ row }">
                <el-tag effect="plain" size="small">{{ ruleExpressionLabel(row.expression) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="版本" width="110" align="center">
              <template #default="{ row }"><span class="batch-text">{{ row.version ?? '-' }}</span></template>
            </el-table-column>
            <el-table-column label="状态" width="100" align="center">
              <template #default="{ row }">
                <el-tag :type="row.enabled ? 'success' : 'info'" effect="light" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="updatedAt" label="更新时间" width="180">
              <template #default="{ row }">{{ formatTime(row.updatedAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="170" fixed="right">
              <template #default="{ row }">
                <el-button size="small" link type="primary" @click="openRuleDialog(row)">编辑</el-button>
                <el-button size="small" link :type="row.enabled ? 'warning' : 'success'" @click="toggleRule(row)">
                  {{ row.enabled ? '停用' : '启用' }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!rulesLoading && rulesList.length === 0" description="暂无取件码规则，点击右上角“新增规则”" :image-size="80" />
        </el-tab-pane>

        <!-- ============ 查询审计 ============ -->
        <el-tab-pane label="查询审计" name="audit">
          <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
            <template #title>记录每笔查询：用户、输入、来源、结果条数与耗时（隐私最小化，仅管理员可见）。</template>
          </el-alert>
          <el-table v-loading="auditLoading" :data="auditList" style="width: 100%" class="data-table">
            <el-table-column prop="createdAt" label="时间" width="180">
              <template #default="{ row }"><span class="batch-text">{{ formatTime(row.createdAt) }}</span></template>
            </el-table-column>
            <el-table-column label="用户" width="140">
              <template #default="{ row }"><span class="batch-text">{{ maskAuditUser(row.openid) }}</span></template>
            </el-table-column>
            <el-table-column label="输入" width="130">
              <template #default="{ row }"><span class="batch-text">{{ row.input || '-' }}</span></template>
            </el-table-column>
            <el-table-column label="类型" width="90" align="center">
              <template #default="{ row }">
                <el-tag effect="plain" size="small">{{ row.inputType === 'mailNo' ? '运单号' : '尾号' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="来源" width="120">
              <template #default="{ row }"><span class="batch-text">{{ row.source || '-' }}</span></template>
            </el-table-column>
            <el-table-column prop="resultCount" label="结果数" width="90" align="center" />
            <el-table-column prop="durationMs" label="耗时(ms)" width="110" align="center" />
            <el-table-column prop="errorCode" label="错误码" min-width="100">
              <template #default="{ row }"><span class="batch-text">{{ row.errorCode || '-' }}</span></template>
            </el-table-column>
          </el-table>
          <div class="table-footer">
            <el-pagination
              v-model:current-page="auditPage"
              v-model:page-size="auditPageSize"
              :page-sizes="[10, 20, 50]"
              :total="auditTotal"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="fetchAuditList"
              @size-change="fetchAuditList"
            />
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 菜鸟同步弹窗 -->
    <el-dialog
      v-model="syncDialogVisible"
      title="同步菜鸟包裹信息"
      width="min(980px, 96vw)"
      :close-on-click-modal="!syncing"
      :close-on-press-escape="!syncing"
      :show-close="!syncing"
      class="sync-dialog"
    >
      <div class="sync-agent-status">
        <div class="sync-agent-status__body">
          <span class="sync-agent-status__label">本机同步助手</span>
          <el-tag :type="syncAgentTagType" effect="light" round>
            {{ syncAgentStatusText }}
          </el-tag>
          <span v-if="syncAgentStatus === 'ready'" class="sync-agent-status__version">v{{ syncAgentVersion }}</span>
        </div>
        <div class="sync-agent-status__actions">
          <el-button size="small" :loading="syncAgentStatus === 'checking'" @click="checkSyncAgent">
            <el-icon><Refresh /></el-icon>
            重新检测
          </el-button>
          <el-button
            v-if="syncAgentStatus === 'offline' || syncAgentStatus === 'incompatible'"
            tag="a"
            type="primary"
            size="small"
            :href="syncAgentDownloadUrl"
            download
          >
            <el-icon><Download /></el-icon>
            下载安装包
          </el-button>
        </div>
      </div>
      <el-alert
        v-if="syncAgentStatus === 'offline' || syncAgentStatus === 'incompatible'"
        :type="syncAgentStatus === 'incompatible' ? 'warning' : 'error'"
        :closable="false"
        show-icon
        class="sync-agent-help"
      >
        <template #title>{{ syncAgentHelpText }}</template>
      </el-alert>
      <template v-if="syncAgentStatus === 'ready'">
        <div class="sync-automation-layout">
          <section class="sync-accounts-section">
            <div class="sync-section-head">
              <div>
                <h3>菜鸟账号</h3>
                <span>{{ syncSettings.accounts.length }} / 8 个账号</span>
              </div>
              <el-button size="small" :icon="Plus" :disabled="syncing || syncSettings.accounts.length >= 8" @click="handleAddSyncAccount">添加账号</el-button>
            </div>
            <div class="sync-login-credentials" aria-label="驿站登录提示">
              <span>建立登录时会弹出 Chrome，请在窗口中手动完成菜鸟账号登录。</span>
            </div>
            <div class="sync-account-list">
              <div v-for="account in syncSettings.accounts" :key="account.id" class="sync-account-row">
                <div class="sync-account-main">
                  <div class="sync-account-title">
                    <strong>{{ account.name }}</strong>
                    <el-tag :type="syncAccountTagType(account)" size="small" effect="light">{{ syncAccountStatusText(account) }}</el-tag>
                  </div>
                  <div class="sync-account-meta">
                    <span v-if="account.lastSuccessAt">最近成功 {{ formatSyncTime(account.lastSuccessAt) }}</span>
                    <span v-else>尚未完成同步</span>
                    <span v-if="account.lastMessage">{{ account.lastMessage }}</span>
                  </div>
                </div>
                <div class="sync-account-actions">
                  <el-switch v-model="account.enabled" :disabled="syncing" @change="handleToggleSyncAccount(account)" />
                  <el-button size="small" :disabled="syncing" @click="handleLoginSyncAccount(account)">建立登录</el-button>
                  <el-button size="small" :icon="Refresh" :disabled="syncing || !account.enabled" @click="handleSingleAccountSync(account)" />
                  <el-button size="small" :icon="Delete" :disabled="syncing || syncSettings.accounts.length <= 1" @click="handleRemoveSyncAccount(account)" />
                </div>
              </div>
            </div>
          </section>

          <aside class="sync-automation-panel">
            <section class="sync-panel-section">
              <div class="sync-section-head sync-section-head--compact">
                <div>
                  <h3>云端设备</h3>
                  <span>签名导入权限</span>
                </div>
                <el-tag :type="syncSettings.device.bound ? 'success' : 'warning'" size="small">
                  {{ syncSettings.device.bound ? '已绑定' : '未绑定' }}
                </el-tag>
              </div>
              <template v-if="syncSettings.device.bound">
                <div class="sync-device-id">{{ syncSettings.device.deviceId }}</div>
                <div v-if="currentSyncCloudDevice?.lastRun" class="sync-last-run">
                  最近运行：{{ currentSyncCloudDevice.lastRun.message || currentSyncCloudDevice.lastRun.status }}
                </div>
                <el-button size="small" type="danger" plain :disabled="syncing" @click="handleRevokeSyncDevice">撤销设备</el-button>
              </template>
              <template v-else>
                <el-alert class="sync-first-use-hint" type="info" :closable="false" show-icon>
                  <template #title>首次使用：为这台电脑创建独立的同步凭证</template>
                  <template #default>绑定后添加菜鸟账号并建立登录，会话与凭证只保存在当前电脑。</template>
                </el-alert>
                <el-button type="primary" :loading="syncDeviceBinding" :disabled="syncing" @click="handleBindSyncDevice">初始化并绑定此电脑</el-button>
              </template>
            </section>

            <section class="sync-panel-section">
              <div class="sync-section-head sync-section-head--compact">
                <div>
                  <h3>每日计划</h3>
                  <span>关闭后台后仍会执行</span>
                </div>
                <el-switch v-model="syncScheduleForm.enabled" :disabled="!syncSettings.device.bound || syncing" />
              </div>
              <el-form label-position="top" class="sync-schedule-form" @submit.prevent>
                <el-form-item label="执行时间">
                  <el-time-select v-model="syncScheduleForm.time" start="00:00" step="00:30" end="23:30" style="width: 100%" />
                </el-form-item>
                <el-form-item label="同步最近天数">
                  <el-input-number v-model="syncScheduleForm.days" :min="1" :max="31" controls-position="right" style="width: 100%" />
                </el-form-item>
                <el-button :icon="Check" :loading="syncScheduleSaving" :disabled="syncing || !syncSettings.device.bound" @click="handleSaveSyncSchedule">保存计划</el-button>
              </el-form>
            </section>
          </aside>
        </div>

        <section class="sync-manual-section">
          <div class="sync-section-head sync-section-head--compact">
            <div>
              <h3>立即同步全部账号</h3>
              <span>导出后自动补全姓名和手机号，并生成补全 Excel、写入云端</span>
            </div>
          </div>
          <el-form :model="syncForm" label-width="80px" @submit.prevent>
            <el-row :gutter="12">
              <el-col :xs="24" :sm="8">
                <el-form-item label="开始日期" required>
                  <el-date-picker v-model="syncForm.startDate" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" style="width: 100%" />
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="8">
                <el-form-item label="结束日期" required>
                  <el-date-picker v-model="syncForm.endDate" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" style="width: 100%" />
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="8">
                <el-form-item label="服务地址">
                  <el-input v-model="syncForm.serverUrl" placeholder="http://127.0.0.1:8787" />
                </el-form-item>
              </el-col>
            </el-row>
          </el-form>
        </section>
      </template>
      <el-alert v-if="syncMessage" type="info" :closable="false" show-icon class="sync-progress-alert">
        <template #title>{{ syncMessage }}</template>
      </el-alert>
      <div v-if="syncEnrichedFiles.length" class="sync-enriched-files">
        <span>补全 Excel</span>
        <el-button
          v-for="file in syncEnrichedFiles"
          :key="file.fileName"
          tag="a"
          type="success"
          plain
          size="small"
          :icon="Download"
          :href="syncEnrichedDownloadUrl(file.fileName)"
          download
        >{{ file.accountName }}</el-button>
      </div>
      <template #footer>
        <el-button :disabled="syncing" @click="syncDialogVisible = false">取消</el-button>
        <el-button v-if="syncAgentStatus === 'ready'" type="primary" :loading="syncing" @click="handleSyncSubmit">同步全部账号</el-button>
      </template>
    </el-dialog>

    <!-- 取件规则编辑弹窗 -->
    <el-dialog v-model="ruleDialogVisible" :title="ruleForm.id ? '编辑取件码规则' : '新增取件码规则'" width="min(460px, 92vw)">
      <el-form :model="ruleForm" label-width="96px" @submit.prevent>
        <el-form-item label="规则名称" required>
          <el-input v-model="ruleForm.name" placeholder="如 货架号+尾号" maxlength="40" />
        </el-form-item>
        <el-form-item label="表达式" required>
          <el-select v-model="ruleForm.expression" style="width: 100%">
            <el-option label="货架号 + 运单号后4位" value="shelf+tail" />
          </el-select>
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="ruleForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ruleDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="ruleSaving" @click="saveRule">保存</el-button>
      </template>
    </el-dialog>

    <!-- 手动新增弹窗 -->
    <el-dialog
      v-model="createDialogVisible"
      title="新增取件记录"
      width="min(680px, 92vw)"
      :close-on-click-modal="!creating"
      :close-on-press-escape="!creating"
      :show-close="!creating"
    >
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
        <template #title>取件码可直接填写；也可先填“货架号 + 运单号”，点“自动生成”得到“货架号 + 运单号后4位”</template>
      </el-alert>
      <el-form ref="createFormRef" :model="createForm" label-width="96px" @submit.prevent>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="取件码" required>
              <el-input v-model="createForm.pickupCode" placeholder="如 2-37556" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="自动生成">
              <el-button size="small" :icon="MagicStick" @click="handleAutoGenCode">按货架号+运单号生成</el-button>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="运单号">
              <el-input v-model="createForm.mailNo" placeholder="选填（与手机号至少一项）" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="货架号">
              <el-input v-model="createForm.shelfNo" placeholder="如 2-3" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="手机号">
              <el-input v-model="createForm.phone" placeholder="选填（与运单号至少一项）" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="姓名">
              <el-input v-model="createForm.recipientName" placeholder="选填" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="物流公司">
              <el-input v-model="createForm.expressCompany" placeholder="如 顺丰速运" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="包裹状态">
              <el-input v-model="createForm.packageStatus" placeholder="如 已到站" clearable />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="入库时间">
              <el-date-picker
                v-model="createForm.inboundTime"
                type="datetime"
                value-format="YYYY-MM-DD HH:mm:ss"
                placeholder="选填"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="是否预售下沉">
              <el-select v-model="createForm.isPresaleDownstream" placeholder="未知" clearable style="width: 100%">
                <el-option label="是" :value="true" />
                <el-option label="否" :value="false" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <el-button :disabled="creating" @click="createDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="handleCreateSubmit">保存</el-button>
      </template>
    </el-dialog>

    <!-- Excel 导入弹窗 -->
    <el-dialog
      v-model="importDialogVisible"
      title="导入 Excel 取件数据"
      width="min(1100px, 92vw)"
      :close-on-click-modal="!importing"
      :close-on-press-escape="!importing"
      :show-close="!importing"
      @close="handleImportCancel"
    >
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
        <template #title>Excel 表需包含以下列（表头名称兼容多种写法）</template>
        <div class="format-hint">
          <div>方式一（驿站导出）：运单号 + 货架号 → 取件码自动生成（货架号 + 运单号后4位）</div>
          <div>方式二（原格式）：手机号 / 姓名 / 取件码（可另含运单号、货架号、物流公司、包裹状态、入库时间、是否预售下沉）</div>
        </div>
      </el-alert>

      <el-upload
        ref="uploadRef"
        :auto-upload="false"
        :limit="1"
        accept=".xlsx,.xls"
        :on-change="handleFileChange"
        :on-exceed="handleExceed"
        drag
      >
        <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
        <div class="el-upload__text">将 Excel 文件拖到此处，或<em>点击上传</em></div>
        <template #tip>
          <div class="el-upload__tip">仅支持 .xlsx / .xls 格式，超过 500 条时会自动分批导入</div>
        </template>
      </el-upload>

      <div v-if="previewData.length > 0" class="preview-section">
        <el-divider content-position="left">预览（前 5 条）</el-divider>
        <el-table :data="previewData" size="small" border>
          <el-table-column prop="phone" label="手机号" min-width="130">
            <template #default="{ row }">{{ row.phone || '-' }}</template>
          </el-table-column>
          <el-table-column prop="mailNo" label="运单号" min-width="170">
            <template #default="{ row }">{{ row.mailNo || '-' }}</template>
          </el-table-column>
          <el-table-column prop="recipientName" label="姓名" />
          <el-table-column prop="shelfNo" label="货架号" width="100">
            <template #default="{ row }">{{ row.shelfNo || '-' }}</template>
          </el-table-column>
          <el-table-column prop="pickupCode" label="取件码" />
          <el-table-column prop="expressCompany" label="物流公司" min-width="120">
            <template #default="{ row }">{{ row.expressCompany || '-' }}</template>
          </el-table-column>
          <el-table-column prop="packageStatus" label="包裹状态" min-width="190">
            <template #default="{ row }">{{ row.packageStatus || '-' }}</template>
          </el-table-column>
          <el-table-column prop="inboundTime" label="入库时间" min-width="170">
            <template #default="{ row }">{{ row.inboundTime || '-' }}</template>
          </el-table-column>
          <el-table-column prop="isPresaleDownstream" label="是否预售下沉" width="120" align="center">
            <template #default="{ row }">{{ formatPresaleDownstream(row.isPresaleDownstream) }}</template>
          </el-table-column>
        </el-table>
      </div>

      <template #footer>
        <span v-if="importing" class="import-progress">正在导入 {{ importProgress.completed }} / {{ importProgress.total }} 条</span>
        <el-button :disabled="importing" @click="handleImportCancel">取消</el-button>
        <el-button type="primary" :loading="importing" :disabled="parsedRecords.length === 0" @click="handleImportConfirm">
          确认导入 ({{ parsedRecords.length }} 条)
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Check, Delete, Download, MagicStick, Plus, RefreshRight, Upload, UploadFilled, Refresh, Search, Setting } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as XLSX from 'xlsx'
import { parsePickupImportMatrix, normalizeText, buildPickupCode } from '@/utils/pickupImport'
import PageHead from '@/components/PageHead.vue'
import TableSearch from '@/components/TableSearch.vue'
import DataSourceBadge from '@/components/DataSourceBadge.vue'
import {
  getPickupPage,
  deletePickup,
  batchDeletePickup,
  confirmPickup,
  createPickup,
  getPickupRules,
  savePickupRule,
  getPickupAuditList,
  batchClearPickupBatches,
  batchImportPickup,
  getPickupBatchList,
  clearPickupBatch,
  getCainiaoConfig,
  saveCainiaoConfig,
  testCainiao,
  queryCainiaoPackage,
  cleanCainiaoCache,
  getCainiaoCleanLogs,
  testCainiaoNotify,
  createPickupSyncDevice,
  getPickupSyncDevices,
  revokePickupSyncDevice,
} from '@/api/pickup'

const statusOptions = [
  { label: '待取件', value: 'pending' },
  { label: '已取件', value: 'picked' },
]

const activeTab = ref('records')

// ============ 取件记录 ============
const searchForm = ref({ keyword: '', status: '', batchId: '' })
const currentPage = ref(1)
const pageSize = ref(10)
const tableData = ref([])
const total = ref(0)
const loading = ref(false)

// ============ 批次管理 ============
const batchList = ref([])
const batchLoading = ref(false)

// ============ 导入相关 ============
const importDialogVisible = ref(false)
const importing = ref(false)
const parsedRecords = ref([])
const previewData = ref([])
const uploadRef = ref(null)
const importProgress = ref({ completed: 0, total: 0 })

// ============ 显示列设置（本地记忆）============
const COLUMN_STORAGE_KEY = 'pickup_visible_columns'
const columnOptions = [
  { key: 'pickupCode', label: '取件码' },
  { key: 'recipientName', label: '姓名' },
  { key: 'phone', label: '手机号' },
  { key: 'mailNoSuffix', label: '运单号尾号' },
  { key: 'mailNo', label: '运单号' },
  { key: 'shelfNo', label: '货架号' },
  { key: 'expressCompany', label: '物流公司' },
  { key: 'packageStatus', label: '包裹状态' },
  { key: 'inboundTime', label: '入库时间' },
  { key: 'isPresaleDownstream', label: '是否预售下沉' },
  { key: 'source', label: '来源' },
  { key: 'batchId', label: '批次' },
  { key: 'status', label: '取件状态' },
  { key: 'createTime', label: '导入时间' },
  { key: 'actions', label: '操作' },
]
const DEFAULT_VISIBLE_COLUMNS = Object.fromEntries(columnOptions.map((column) => [column.key, true]))

function loadVisibleColumns() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMN_STORAGE_KEY) || 'null')
    if (saved && typeof saved === 'object') {
      return { ...DEFAULT_VISIBLE_COLUMNS, ...saved }
    }
  } catch (err) {
    // 本地存储异常时回退默认值
  }
  return { ...DEFAULT_VISIBLE_COLUMNS }
}

const visibleColumns = ref(loadVisibleColumns())
const visibleColumnList = ref(
  columnOptions.filter((column) => visibleColumns.value[column.key]).map((column) => column.key)
)
const allColumnsVisible = computed(() => visibleColumnList.value.length === columnOptions.length)

watch(visibleColumnList, (list) => {
  const next = Object.fromEntries(columnOptions.map((column) => [column.key, list.includes(column.key)]))
  visibleColumns.value = next
  try {
    localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(next))
  } catch (err) {
    // 忽略本地存储写入失败
  }
})

const handleToggleAllColumns = (checked) => {
  visibleColumnList.value = checked ? columnOptions.map((column) => column.key) : []
}

const handleResetColumns = () => {
  visibleColumnList.value = columnOptions.map((column) => column.key)
  ElMessage.success('已恢复默认显示列')
}

const searchFields = computed(() => [
  { prop: 'keyword', label: '关键词', type: 'input', placeholder: '搜索姓名/手机号/运单号/取件码' },
  { prop: 'status', label: '状态', type: 'select', placeholder: '全部状态', options: statusOptions },
  { prop: 'batchId', label: '批次', type: 'input', placeholder: '批次 ID' },
])

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getPickupPage({ page: currentPage.value, pageSize: pageSize.value, ...searchForm.value })
    tableData.value = res.data.list
    total.value = res.data.total
  } catch (err) {
    ElMessage.error(err.message || '查询失败')
  } finally {
    loading.value = false
  }
}

const fetchBatchList = async () => {
  batchLoading.value = true
  try {
    const res = await getPickupBatchList()
    batchList.value = res.data.list
  } catch (err) {
    ElMessage.error(err.message || '批次查询失败')
  } finally {
    batchLoading.value = false
  }
}

const handleSearch = () => { currentPage.value = 1; fetchData() }
const handleReset = () => { currentPage.value = 1; fetchData() }

const selectedRows = ref([])
const deletingBatch = ref(false)

const handleSelectionChange = (rows) => {
  selectedRows.value = rows
}

const handleBatchDelete = () => {
  const ids = selectedRows.value.map((row) => row._id).filter(Boolean)
  if (!ids.length) return
  ElMessageBox.confirm(`确定要批量删除选中的 ${ids.length} 条取件记录吗？此操作不可恢复。`, '批量删除', {
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
    type: 'error',
    confirmButtonClass: 'el-button--danger',
  })
    .then(async () => {
      deletingBatch.value = true
      try {
        const res = await batchDeletePickup({ ids })
        ElMessage.success(res.message || `已删除 ${ids.length} 条记录`)
        selectedRows.value = []
        fetchData()
      } catch (err) {
        ElMessage.error(err.message || '批量删除失败')
      } finally {
        deletingBatch.value = false
      }
    })
    .catch(() => {})
}

const handleDelete = (row) => {
  ElMessageBox.confirm(`确定要删除取件码"${row.pickupCode}"的记录吗？`, '提示', { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' })
    .then(async () => {
      await deletePickup({ id: row._id })
      ElMessage.success('删除成功')
      fetchData()
    })
    .catch(() => {})
}

const confirmingId = ref('')

const handleConfirmPickup = (row) => {
  ElMessageBox.confirm(`确认取件码"${row.pickupCode}"对应的包裹已被取走？确认后小程序查询将不再显示该包裹。`, '确认取件', {
    confirmButtonText: '确认取件',
    cancelButtonText: '取消',
    type: 'warning',
  })
    .then(async () => {
      confirmingId.value = row._id
      try {
        const res = await confirmPickup({ id: row._id })
        ElMessage.success(res.message || '取件成功')
        fetchData()
        fetchBatchList()
      } catch (err) {
        ElMessage.error(err.message || '确认取件失败')
      } finally {
        confirmingId.value = ''
      }
    })
    .catch(() => {})
}

// ============ 手动新增 ============
const createDialogVisible = ref(false)
const creating = ref(false)
const createForm = ref(createEmptyPickupForm())

function createEmptyPickupForm() {
  return {
    pickupCode: '',
    mailNo: '',
    shelfNo: '',
    phone: '',
    recipientName: '',
    expressCompany: '',
    packageStatus: '',
    inboundTime: '',
    isPresaleDownstream: null,
  }
}

const handleOpenCreate = () => {
  createForm.value = createEmptyPickupForm()
  createDialogVisible.value = true
}

const handleAutoGenCode = () => {
  const mailNo = String(createForm.value.mailNo || '').trim()
  const shelfNo = String(createForm.value.shelfNo || '').trim()
  if (!shelfNo || mailNo.length < 4) {
    ElMessage.warning('请先填写货架号和运单号（运单号至少 4 位）')
    return
  }
  createForm.value.pickupCode = buildPickupCode(shelfNo, mailNo)
  ElMessage.success(`已生成取件码：${createForm.value.pickupCode}`)
}

const handleCreateSubmit = async () => {
  const form = createForm.value
  const pickupCode = String(form.pickupCode || '').trim()
  const mailNo = String(form.mailNo || '').trim().toUpperCase()
  const phone = String(form.phone || '').trim()
  if (!pickupCode) return ElMessage.warning('请填写取件码，或先填货架号+运单号后点“自动生成”')
  if (mailNo && !/^[A-Za-z0-9-]{6,40}$/.test(mailNo)) return ElMessage.warning('运单号格式不正确')
  if (phone && !/^\d{7,15}$/.test(phone)) return ElMessage.warning('手机号格式不正确')
  if (!mailNo && !phone) return ElMessage.warning('运单号和手机号至少填写一项')

  creating.value = true
  try {
    const res = await createPickup({
      pickupCode,
      mailNo,
      shelfNo: String(form.shelfNo || '').trim(),
      phone,
      recipientName: String(form.recipientName || '').trim(),
      expressCompany: String(form.expressCompany || '').trim(),
      packageStatus: String(form.packageStatus || '').trim(),
      inboundTime: form.inboundTime || '',
      isPresaleDownstream: form.isPresaleDownstream,
    })
    ElMessage.success(res.message || '新增成功')
    createDialogVisible.value = false
    fetchData()
    fetchBatchList()
  } catch (err) {
    ElMessage.error(err.message || '新增失败')
  } finally {
    creating.value = false
  }
}

// ============ 取件规则（必出取件码引擎） ============
const rulesLoading = ref(false)
const rulesList = ref([])
const ruleDialogVisible = ref(false)
const ruleSaving = ref(false)
const ruleForm = ref({ id: '', name: '', expression: 'shelf+tail', enabled: true })

const ruleExpressionLabel = (expr) => (expr === 'shelf+tail' ? '货架号 + 运单号后4位' : expr || '-')

const fetchRules = async () => {
  rulesLoading.value = true
  try {
    const res = await getPickupRules()
    rulesList.value = res.data.list || []
  } catch (err) {
    ElMessage.error(err.message || '规则查询失败')
  } finally {
    rulesLoading.value = false
  }
}

const openRuleDialog = (row) => {
  ruleForm.value = row
    ? { id: row._id, name: row.name, expression: row.expression || 'shelf+tail', enabled: !!row.enabled }
    : { id: '', name: '', expression: 'shelf+tail', enabled: true }
  ruleDialogVisible.value = true
}

const saveRule = async () => {
  const form = ruleForm.value
  if (!String(form.name || '').trim()) return ElMessage.warning('请填写规则名称')
  ruleSaving.value = true
  try {
    const res = await savePickupRule(form)
    ElMessage.success(res.message || '保存成功')
    ruleDialogVisible.value = false
    fetchRules()
  } catch (err) {
    ElMessage.error(err.message || '保存失败')
  } finally {
    ruleSaving.value = false
  }
}

const toggleRule = async (row) => {
  try {
    const res = await savePickupRule({ id: row._id, name: row.name, expression: row.expression, enabled: !row.enabled })
    ElMessage.success(res.message || '已更新')
    fetchRules()
  } catch (err) {
    ElMessage.error(err.message || '操作失败')
  }
}

// ============ 查询审计 ============
const auditLoading = ref(false)
const auditList = ref([])
const auditTotal = ref(0)
const auditPage = ref(1)
const auditPageSize = ref(10)

const maskAuditUser = (openid) => {
  const value = String(openid || '')
  if (!value) return '-'
  if (value.length <= 6) return value.slice(0, 3) + '***'
  return value.slice(0, 3) + '****' + value.slice(-4)
}

const fetchAuditList = async () => {
  auditLoading.value = true
  try {
    const res = await getPickupAuditList({ page: auditPage.value, pageSize: auditPageSize.value })
    auditList.value = res.data.list || []
    auditTotal.value = res.data.total || 0
  } catch (err) {
    ElMessage.error(err.message || '审计查询失败')
  } finally {
    auditLoading.value = false
  }
}

// ============ 菜鸟同步 ============
const syncDialogVisible = ref(false)
const syncing = ref(false)
const syncMessage = ref('')
const syncPollTimer = ref(null)
const syncFinished = ref(false)
const syncEnrichedFiles = ref([])
const syncForm = ref(createSyncForm())
const syncAgentStatus = ref('idle')
const syncAgentVersion = ref('')
const syncAgentDownloadUrl = `${window.location.origin}/downloads/cainiao-sync-agent.zip?v=3.2.0`
const syncIngestUrl = import.meta.env.VITE_PICKUP_SYNC_INGEST_URL || `${window.location.origin}/api/pickup-sync`
const syncDeviceBinding = ref(false)
const syncScheduleSaving = ref(false)
const syncCloudDevices = ref([])
const syncSettings = ref({
  device: { bound: false },
  schedule: { enabled: false, time: '02:00', days: 7, retryCount: 3 },
  accounts: [],
})
const syncScheduleForm = ref({ enabled: false, time: '02:00', days: 7 })

const currentSyncCloudDevice = computed(() => (
  syncCloudDevices.value.find((device) => device.deviceId === syncSettings.value.device.deviceId) || null
))

const syncAgentTagType = computed(() => ({
  ready: 'success',
  incompatible: 'warning',
  offline: 'danger',
}[syncAgentStatus.value] || 'info'))

const syncAgentStatusText = computed(() => ({
  idle: '等待检测',
  checking: '正在检测',
  ready: '已运行',
  incompatible: '需要更新',
  offline: '未运行',
}[syncAgentStatus.value] || '未知'))

const syncAgentHelpText = computed(() => (
  syncAgentStatus.value === 'incompatible'
    ? '本机同步助手版本过旧，请下载新安装包并运行 install-agent.cmd 完成更新。'
    : '首次使用请下载安装包，解压后运行 install-agent.cmd。安装完成后会立即启动，以后登录 Windows 时自动运行。'
))

function createSyncForm() {
  const end = new Date()
  end.setDate(end.getDate() - 1)
  const start = new Date(end)
  start.setDate(start.getDate() - 6)
  const pad = (n) => String(n).padStart(2, '0')
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return {
    startDate: fmt(start),
    endDate: fmt(end),
    serverUrl: localStorage.getItem('pickup_sync_server_url') || 'http://127.0.0.1:8787',
  }
}

const normalizeSyncServerUrl = () => syncForm.value.serverUrl.trim().replace(/\/$/, '')
const syncEnrichedDownloadUrl = (fileName) => `${normalizeSyncServerUrl()}/api/downloads/${encodeURIComponent(fileName)}`

async function callSyncAgent(path, options = {}) {
  const request = { ...options }
  if (request.body && typeof request.body !== 'string') {
    request.headers = { 'Content-Type': 'application/json', ...(request.headers || {}) }
    request.body = JSON.stringify(request.body)
  }
  const res = await fetch(`${normalizeSyncServerUrl()}${path}`, request)
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.success) {
    const error = new Error(data.message || `HTTP ${res.status}`)
    error.code = data.code || ''
    error.status = res.status
    throw error
  }
  return data
}

const formatSyncTime = (value) => {
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? '-' : time.toLocaleString('zh-CN', { hour12: false })
}

const syncAccountStatusText = (account) => ({
  needs_login: '需要登录',
  success: '正常',
  running: '同步中',
  error: '失败',
  partial: '部分完成',
  ready: '已登录',
  never: '未同步',
}[account.sessionStatus === 'needs_login' ? 'needs_login' : account.lastStatus] || '待检测')

const syncAccountTagType = (account) => ({
  needs_login: 'warning',
  success: 'success',
  running: 'primary',
  error: 'danger',
  partial: 'warning',
  ready: 'success',
}[account.sessionStatus === 'needs_login' ? 'needs_login' : account.lastStatus] || 'info')

async function loadSyncSettings() {
  const [local, cloud] = await Promise.all([
    callSyncAgent('/api/settings'),
    getPickupSyncDevices().catch(() => ({ data: { list: [] } })),
  ])
  const localSettings = local?.data && typeof local.data === 'object' ? local.data : {}
  syncSettings.value = {
    device: localSettings.device && typeof localSettings.device === 'object' ? localSettings.device : { bound: false },
    schedule: localSettings.schedule && typeof localSettings.schedule === 'object'
      ? localSettings.schedule
      : { enabled: false, time: '02:00', days: 7, retryCount: 3 },
    accounts: Array.isArray(localSettings.accounts) ? localSettings.accounts : [],
  }
  syncScheduleForm.value = {
    enabled: syncSettings.value.schedule.enabled === true,
    time: syncSettings.value.schedule.time || '02:00',
    days: Number(syncSettings.value.schedule.days) || 7,
  }
  syncCloudDevices.value = cloud.data?.list || []
}

async function checkSyncAgent() {
  syncAgentStatus.value = 'checking'
  syncAgentVersion.value = ''
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 3000)
  try {
    const res = await fetch(`${normalizeSyncServerUrl()}/api/health`, { signal: controller.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    syncAgentVersion.value = data.version || ''
    syncAgentStatus.value = data.success && data.protocolVersion >= 5 ? 'ready' : 'incompatible'
  } catch {
    syncAgentStatus.value = 'offline'
  } finally {
    window.clearTimeout(timeout)
  }
  return syncAgentStatus.value === 'ready'
}

const handleSyncOpen = async () => {
  syncForm.value = createSyncForm()
  syncMessage.value = ''
  syncEnrichedFiles.value = []
  syncDialogVisible.value = true
  const ready = await checkSyncAgent()
  if (ready) await loadSyncSettings().catch((err) => ElMessage.error('读取同步配置失败：' + err.message))
}

function beginSyncPolling(message = '任务已提交，等待执行 ...') {
  syncing.value = true
  syncMessage.value = message
  syncFinished.value = false
  stopSyncPolling()
  syncPollTimer.value = setInterval(pollSyncJob, 2500)
}

async function handleBindSyncDevice() {
  let createdDevice = null
  try {
    const { value } = await ElMessageBox.prompt('为这台同步电脑设置一个名称', '绑定无人值守设备', {
      confirmButtonText: '创建并绑定',
      cancelButtonText: '取消',
      inputValue: `同步电脑 ${new Date().toLocaleDateString('zh-CN')}`,
      inputPattern: /^.{1,60}$/,
      inputErrorMessage: '设备名称长度应为 1-60 个字符',
    })
    syncDeviceBinding.value = true
    const cloud = await createPickupSyncDevice({ name: value.trim() })
    createdDevice = cloud.data
    await callSyncAgent('/api/device/bind', {
      method: 'POST',
      body: { deviceId: createdDevice.deviceId, deviceSecret: createdDevice.deviceSecret, ingestUrl: syncIngestUrl },
    })
    await loadSyncSettings()
    ElMessage.success('此电脑已具备无人值守导入权限')
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    if (createdDevice?.deviceId) await revokePickupSyncDevice({ deviceId: createdDevice.deviceId }).catch(() => {})
    if (String(err.message || '').includes('同步设备主密钥未配置')) {
      await ElMessageBox.alert('云端同步服务尚未初始化。请重新部署同步服务后，再点击“初始化并绑定此电脑”。', '需要初始化同步服务', {
        confirmButtonText: '知道了',
        type: 'warning',
      })
      return
    }
    ElMessage.error(err.message || '设备绑定失败')
  } finally {
    syncDeviceBinding.value = false
  }
}

async function handleRevokeSyncDevice() {
  const deviceId = syncSettings.value.device.deviceId
  await ElMessageBox.confirm('撤销后这台电脑将立即停止无人值守导入，每日计划也会关闭。', '撤销同步设备', {
    confirmButtonText: '确认撤销', cancelButtonText: '取消', type: 'warning',
  })
  try {
    await revokePickupSyncDevice({ deviceId })
    await callSyncAgent('/api/device/bind', { method: 'DELETE' })
    await loadSyncSettings()
    ElMessage.success('同步设备已撤销')
  } catch (err) {
    ElMessage.error(err.message || '撤销设备失败')
  }
}

async function handleAddSyncAccount() {
  try {
    const { value } = await ElMessageBox.prompt('输入用于区分会话的账号名称，例如“一号驿站”', '添加菜鸟账号', {
      confirmButtonText: '添加', cancelButtonText: '取消', inputPattern: /^.{1,60}$/, inputErrorMessage: '账号名称长度应为 1-60 个字符',
    })
    await callSyncAgent('/api/accounts', { method: 'POST', body: { name: value.trim() } })
    await loadSyncSettings()
    ElMessage.success('账号已添加，请点击“建立登录”')
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err.message || '添加账号失败')
  }
}

async function handleToggleSyncAccount(account) {
  const enabled = account.enabled
  try {
    await callSyncAgent(`/api/accounts/${account.id}`, { method: 'PATCH', body: { enabled } })
    await loadSyncSettings()
  } catch (err) {
    account.enabled = !enabled
    ElMessage.error(err.message || '更新账号失败')
  }
}

async function handleRemoveSyncAccount(account) {
  try {
    await ElMessageBox.confirm(`删除“${account.name}”及其本机登录会话？`, '删除菜鸟账号', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    })
    await callSyncAgent(`/api/accounts/${account.id}?removeSession=true`, { method: 'DELETE' })
    await loadSyncSettings()
    ElMessage.success('账号已删除')
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(err.message || '删除账号失败')
  }
}

async function handleLoginSyncAccount(account) {
  try {
    await callSyncAgent(`/api/accounts/${account.id}/login`, { method: 'POST' })
    beginSyncPolling(`${account.name}：请在弹出的 Chrome 中完成登录`)
  } catch (err) {
    ElMessage.error(err.message || '启动登录失败')
  }
}

async function handleSingleAccountSync(account) {
  try {
    await callSyncAgent(`/api/accounts/${account.id}/sync`, {
      method: 'POST',
      body: { startDate: syncForm.value.startDate, endDate: syncForm.value.endDate },
    })
    beginSyncPolling(`${account.name}：同步任务已提交`)
  } catch (err) {
    ElMessage.error(err.message || '启动同步失败')
  }
}

async function handleSaveSyncSchedule() {
  syncScheduleSaving.value = true
  try {
    const result = await callSyncAgent('/api/settings/schedule', { method: 'PUT', body: syncScheduleForm.value })
    syncSettings.value.schedule = result.data
    ElMessage.success(result.data.enabled ? `每日 ${result.data.time} 自动同步` : '每日自动同步已关闭')
  } catch (err) {
    ElMessage.error(err.message || '保存自动计划失败')
  } finally {
    syncScheduleSaving.value = false
  }
}

function stopSyncPolling() {
  if (syncPollTimer.value) {
    clearInterval(syncPollTimer.value)
    syncPollTimer.value = null
  }
}

async function pollSyncJob() {
  try {
    const res = await fetch(`${normalizeSyncServerUrl()}/api/jobs/status`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    if (!data.job) return
    syncMessage.value = data.job.stage ? `${data.job.stage}：${data.job.message}` : data.job.message
    if (data.job.status === 'done') {
      if (syncFinished.value) return
      syncFinished.value = true
      stopSyncPolling()
      syncEnrichedFiles.value = (data.job.result?.accounts || [])
        .filter((account) => account.enrichedFile)
        .map((account) => ({ accountName: account.accountName, fileName: account.enrichedFile }))
      const records = data.job.result?.records || []
      if (records.length) {
        await importSyncedRecords(records)
      } else {
        syncing.value = false
        const inserted = Number(data.job.result?.insertedCount) || 0
        const updated = Number(data.job.result?.updatedCount) || 0
        const skipped = Number(data.job.result?.skippedCount) || 0
        ElMessage.success(inserted || updated || skipped ? `同步完成：新增 ${inserted} 条，补全 ${updated} 条，重复 ${skipped} 条` : data.job.message)
        await Promise.all([loadSyncSettings(), fetchData(), fetchBatchList()])
      }
    } else if (data.job.status === 'error') {
      if (syncFinished.value) return
      syncFinished.value = true
      stopSyncPolling()
      syncing.value = false
      await loadSyncSettings().catch(() => {})
      ElMessage.error('同步失败：' + data.job.message)
    }
  } catch (err) {
    stopSyncPolling()
    syncing.value = false
    syncAgentStatus.value = 'offline'
    ElMessage.error('无法连接同步服务：' + err.message)
  }
}

async function importSyncedRecords(records) {
  if (!records.length) {
    syncing.value = false
    ElMessage.error('同步助手未返回可导入的记录')
    return
  }
  const batchId = `BATCH_AUTO_${Date.now()}`
  let insertedCount = 0
  let updatedCount = 0
  let skippedCount = 0
  const chunkSize = 500
  try {
    for (let index = 0; index < records.length; index += chunkSize) {
      const chunk = records.slice(index, index + chunkSize)
      syncMessage.value = `导入云数据库：${Math.min(index + chunk.length, records.length)} / ${records.length}`
      const res = await batchImportPickup({ records: chunk, batchId })
      insertedCount += res.data.insertedCount || 0
      updatedCount += res.data.updatedCount || 0
      skippedCount += res.data.skippedCount || 0
    }
    const skippedText = skippedCount ? `，跳过重复 ${skippedCount} 条` : ''
    ElMessage.success(`同步完成：新增 ${insertedCount} 条，补全 ${updatedCount} 条${skippedText}`)
    if (!syncEnrichedFiles.value.length) syncDialogVisible.value = false
    await Promise.all([fetchData(), fetchBatchList()])
  } catch (err) {
    ElMessage.error('导入失败：' + err.message)
  } finally {
    syncing.value = false
  }
}

const handleSyncSubmit = async () => {
  const form = syncForm.value
  if (!form.startDate || !form.endDate) return ElMessage.warning('请选择开始和结束日期')
  if (form.startDate > form.endDate) return ElMessage.warning('开始日期不能晚于结束日期')
  syncing.value = true
  syncMessage.value = '正在提交任务 ...'
  try {
    const ready = await checkSyncAgent()
    if (!ready) throw new Error('本机同步助手未运行或需要更新')
    const res = await fetch(`${normalizeSyncServerUrl()}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: form.startDate, endDate: form.endDate }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    if (!data.success) throw new Error(data.message || '提交失败')
    localStorage.setItem('pickup_sync_server_url', form.serverUrl)
    beginSyncPolling()
  } catch (err) {
    syncing.value = false
    ElMessage.error('提交失败：' + err.message)
  }
}

onUnmounted(stopSyncPolling)

// 从批次管理 tab 点击"查看记录"，跳回记录 tab 并按批次过滤
const handleFilterByBatch = (batchId) => {
  searchForm.value.batchId = batchId
  activeTab.value = 'records'
  currentPage.value = 1
  fetchData()
}

const selectedBatches = ref([])
const batchClearing = ref(false)

const handleBatchSelectionChange = (rows) => {
  selectedBatches.value = rows
}

const handleBatchClear = () => {
  const batchIds = selectedBatches.value.map((row) => row._id).filter(Boolean)
  const totalCount = selectedBatches.value.reduce((sum, row) => sum + (row.count || 0), 0)
  if (!batchIds.length) return
  ElMessageBox.confirm(`确定要清空选中的 ${batchIds.length} 个批次（共 ${totalCount} 条记录）吗？此操作不可恢复。`, '批量清空批次', {
    confirmButtonText: '确认清空',
    cancelButtonText: '取消',
    type: 'error',
    confirmButtonClass: 'el-button--danger',
  })
    .then(async () => {
      batchClearing.value = true
      try {
        const res = await batchClearPickupBatches({ batchIds })
        ElMessage.success(res.message || `已清空 ${batchIds.length} 个批次`)
        selectedBatches.value = []
        fetchBatchList()
        if (activeTab.value === 'records') fetchData()
      } catch (err) {
        ElMessage.error(err.message || '批量清空失败')
      } finally {
        batchClearing.value = false
      }
    })
    .catch(() => {})
}

// 清空整个批次
const handleClearBatch = (row) => {
  ElMessageBox.confirm(
    `确定要清空批次 "${row._id}" 吗？将删除该批次下所有 ${row.count} 条记录，此操作不可恢复。`,
    '危险操作',
    { confirmButtonText: '确认清空', cancelButtonText: '取消', type: 'error', confirmButtonClass: 'el-button--danger' }
  )
    .then(async () => {
      try {
        await clearPickupBatch({ batchId: row._id })
        ElMessage.success('批次已清空')
        fetchBatchList()
        if (activeTab.value === 'records') fetchData()
      } catch (err) {
        ElMessage.error(err.message || '清空失败')
      }
    })
    .catch(() => {})
}

// ============ Excel 导入逻辑 ============

function handleFileChange(file) {
  if (!file?.raw) return
  const reader = new FileReader()
  reader.onload = (e) => {
    try {
      const data = new Uint8Array(e.target.result)
      const workbook = XLSX.read(data, { type: 'array', cellDates: true })
      if (!workbook.SheetNames.length) throw new Error('文件中没有可读取的工作表')
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      // 按行矩阵读取，自动定位表头行（兼容上方带标题行的驿站导出表）
      const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false })
      const records = parsePickupImportMatrix(matrix)

      parsedRecords.value = records
      previewData.value = records.slice(0, 5)
      if (!records.length) throw new Error('未找到有效数据，请检查列名（运单号/货架号，或手机号/姓名/取件码）')
      ElMessage.success(`解析成功，共 ${records.length} 条有效记录`)
    } catch (err) {
      ElMessage.error('Excel 解析失败：' + err.message)
      parsedRecords.value = []
      previewData.value = []
    }
  }
  reader.readAsArrayBuffer(file.raw)
}

function handleExceed() {
  ElMessage.warning('只能上传一个文件，请先移除已有文件')
}

async function handleImportConfirm() {
  if (parsedRecords.value.length === 0) {
    ElMessage.warning('没有可导入的数据')
    return
  }
  importing.value = true
  importProgress.value = { completed: 0, total: parsedRecords.value.length }
  try {
    const batchId = `BATCH_${Date.now()}`
    let insertedCount = 0
    let updatedCount = 0
    let skippedCount = 0
    const chunkSize = 500
    for (let index = 0; index < parsedRecords.value.length; index += chunkSize) {
      const records = parsedRecords.value.slice(index, index + chunkSize)
      const res = await batchImportPickup({ records, batchId })
      insertedCount += res.data.insertedCount || 0
      updatedCount += res.data.updatedCount || 0
      skippedCount += res.data.skippedCount || 0
      importProgress.value.completed = Math.min(index + records.length, parsedRecords.value.length)
    }
    const skippedText = skippedCount ? `，跳过重复 ${skippedCount} 条` : ''
    ElMessage.success(`成功导入 ${insertedCount} 条，补全 ${updatedCount} 条${skippedText}，批次：${batchId}`)
    importing.value = false
    handleImportCancel()
    fetchData()
    if (activeTab.value === 'batches') fetchBatchList()
  } catch (err) {
    ElMessage.error('导入失败：' + err.message)
  } finally {
    importing.value = false
  }
}

function handleImportCancel() {
  if (importing.value) return
  importDialogVisible.value = false
  parsedRecords.value = []
  previewData.value = []
  importProgress.value = { completed: 0, total: 0 }
  uploadRef.value?.clearFiles()
}

function maskPhone(phone) {
  const value = normalizeText(phone)
  if (value.length < 7) return value || '-'
  return `${value.slice(0, 3)}****${value.slice(-4)}`
}

function formatPresaleDownstream(value) {
  if (value === true) return '是'
  if (value === false) return '否'
  return '-'
}

// 时间格式化（兼容 Date 对象和字符串）
function formatTime(t) {
  if (!t) return '-'
  if (typeof t === 'object' && t instanceof Date) return t.toLocaleString()
  if (typeof t === 'object' && t.$date) return new Date(t.$date).toLocaleString()
  return String(t)
}

// ============ 菜鸟驿站开放平台对接 ============
const cainiaoForm = ref({ appKey: '', appSecret: '', session: '', stationId: '', enabled: false })
const cainiaoPlaceholders = ref({ appKey: '', appSecret: '', session: '' })
const cainiaoConfigInfo = ref(null)
const cainiaoSaving = ref(false)
const cainiaoTesting = ref(false)
const cainiaoCleaning = ref(false)
const notifyTesting = ref(false)
const cleanLogs = ref([])
const cleanLogsTotal = ref(0)
const cleanLogsLoading = ref(false)
const cainiaoTestResult = ref(null)
const cainiaoQueryKeyword = ref('')
const cainiaoQueryLoading = ref(false)
const cainiaoQueryList = ref([])
const cainiaoQuerySource = ref('')
const cainiaoQueried = ref(false)
const cainiaoQueryAccountId = ref('')
const cainiaoQueryAccounts = computed(() => (
  syncSettings.value.accounts.filter((account) => account.enabled !== false)
))

watch(activeTab, async (tab) => {
  if (tab !== 'cainiao') return
  const ready = await checkSyncAgent()
  if (!ready) return
  await loadSyncSettings().catch(() => {})
  if (!cainiaoQueryAccounts.value.some((account) => account.id === cainiaoQueryAccountId.value)) {
    cainiaoQueryAccountId.value = cainiaoQueryAccounts.value[0]?.id || ''
  }
})

const cainiaoStageLabels = {
  connected: '已连通',
  'auth-error': '鉴权失败',
  'param-error': '参数异常',
  'network-error': '网络错误',
  'not-configured': '未配置',
}
const stageLabel = (stage) => cainiaoStageLabels[stage] || stage || ''
const configSourceLabel = (source) => (source === 'env' ? '环境变量' : source === 'db' ? '云数据库' : '未配置')

const loadCainiaoConfig = async () => {
  try {
    const res = await getCainiaoConfig()
    cainiaoConfigInfo.value = res.data
    if (res.data.source === 'db') {
      cainiaoPlaceholders.value = { appKey: res.data.appKey, appSecret: '已保存（留空保持不变）', session: res.data.session }
      cainiaoForm.value = {
        appKey: '',
        appSecret: '',
        session: '',
        stationId: res.data.stationId || '',
        enabled: res.data.enabled,
      }
    } else if (res.data.source === 'none') {
      cainiaoPlaceholders.value = { appKey: '', appSecret: '', session: '' }
      cainiaoForm.value = { appKey: '', appSecret: '', session: '', stationId: '', enabled: false }
    }
    // env 来源：密钥由环境变量管理，前端仅展示掩码，不在表单回填
  } catch (err) {
    ElMessage.error(err.message || '读取菜鸟配置失败')
  }
}

const handleSaveCainiao = async () => {
  cainiaoSaving.value = true
  try {
    const res = await saveCainiaoConfig(cainiaoForm.value)
    ElMessage.success(res.message || '保存成功')
    await loadCainiaoConfig()
  } catch (err) {
    ElMessage.error(err.message || '保存失败')
  } finally {
    cainiaoSaving.value = false
  }
}

const handleTestCainiao = async () => {
  cainiaoTesting.value = true
  cainiaoTestResult.value = null
  try {
    const res = await testCainiao()
    const result = res.data || {}
    cainiaoTestResult.value = result
    if (result.ok) ElMessage.success(result.message || '连接成功')
    else ElMessage.warning(result.message || '连接失败')
  } catch (err) {
    ElMessage.error(err.message || '测试失败')
  } finally {
    cainiaoTesting.value = false
  }
}

const handleCleanCainiaoCache = async () => {
  try {
    await ElMessageBox.confirm(
      '将删除本地已过期的菜鸟缓存记录（不影响菜鸟云端数据），确定继续？',
      '清理过期缓存',
      { confirmButtonText: '确认清理', cancelButtonText: '取消', type: 'warning' }
    )
  } catch (err) {
    return
  }
  cainiaoCleaning.value = true
  try {
    const res = await cleanCainiaoCache()
    ElMessage.success(res.message || '清理完成')
    loadCleanLogs()
  } catch (err) {
    ElMessage.error(err.message || '清理失败')
  } finally {
    cainiaoCleaning.value = false
  }
}

const loadCleanLogs = async () => {
  cleanLogsLoading.value = true
  try {
    const res = await getCainiaoCleanLogs({ page: 1, pageSize: 10 })
    cleanLogs.value = res.data.list || []
    cleanLogsTotal.value = res.data.total || 0
  } catch (err) {
    ElMessage.error(err.message || '清理记录查询失败')
  } finally {
    cleanLogsLoading.value = false
  }
}

const handleTestNotify = async () => {
  notifyTesting.value = true
  try {
    const res = await testCainiaoNotify()
    const result = res.data || {}
    if (result.skipped) ElMessage.warning(result.message || '未配置通知（需设置模板 ID 与接收 openid）')
    else ElMessage.success(res.message || '测试通知已发送')
  } catch (err) {
    ElMessage.error(err.message || '通知测试失败')
  } finally {
    notifyTesting.value = false
  }
}

const handleCainiaoQuery = async () => {
  const keyword = String(cainiaoQueryKeyword.value || '').trim()
  if (!keyword) {
    ElMessage.warning('请输入手机号后 4 位或运单号')
    return
  }
  const isPhoneSuffix = /^\d{4}$/.test(keyword)
  const payload = isPhoneSuffix ? { phoneSuffix: keyword } : { mailNo: keyword }
  cainiaoQueryLoading.value = true
  cainiaoQueried.value = true
  cainiaoQuerySource.value = ''
  try {
    if (isPhoneSuffix) {
      const ready = await checkSyncAgent()
      if (!ready) throw new Error(syncAgentStatus.value === 'incompatible'
        ? '本机同步助手版本过旧，请更新后再查询'
        : '本机同步助手未运行，请先安装或启动同步助手')
      await loadSyncSettings()
      const accounts = cainiaoQueryAccounts.value
      if (!accounts.length) throw new Error('本机同步助手没有启用的菜鸟账号')
      if (!accounts.some((account) => account.id === cainiaoQueryAccountId.value)) {
        cainiaoQueryAccountId.value = accounts[0].id
      }
      const account = accounts.find((item) => item.id === cainiaoQueryAccountId.value)
      const local = await callSyncAgent(`/api/accounts/${account.id}/query`, {
        method: 'POST',
        body: payload,
      })
      cainiaoQueryList.value = (local.data.list || []).map((item) => ({
        ...item,
        accountId: local.data.accountId,
        accountName: local.data.accountName,
      }))
      cainiaoQuerySource.value = `本机菜鸟工作台（${local.data.accountName}）`
      if (local.data.truncated) ElMessage.warning('匹配结果超过 20 条，仅显示前 20 条，请缩小查询范围')
    } else {
      const res = await queryCainiaoPackage(payload)
      cainiaoQueryList.value = res.data.list || []
      cainiaoQuerySource.value = res.data.source || ''
    }
    if (!cainiaoQueryList.value.length) {
      ElMessage.info('未查询到待取件包裹')
    }
  } catch (err) {
    ElMessage.error(err.code === 'needs_login' ? '菜鸟登录已失效，请先为该账号重新建立登录' : (err.message || '查询失败'))
    cainiaoQueryList.value = []
  } finally {
    cainiaoQueryLoading.value = false
  }
}

const handleRefresh = () => {
  if (activeTab.value === 'records') fetchData()
  else if (activeTab.value === 'batches') fetchBatchList()
  else if (activeTab.value === 'rules') fetchRules()
  else if (activeTab.value === 'audit') fetchAuditList()
  else loadCainiaoConfig()
}

onMounted(() => {
  fetchData()
  fetchBatchList()
  loadCainiaoConfig()
  loadCleanLogs()
  fetchRules()
  fetchAuditList()
})
</script>

<style lang="scss" scoped>
.page-content { padding: 24px; }
.table-container { background: var(--surface-2); border-radius: 8px; box-shadow: var(--shadow-soft); overflow: hidden; }
.page-tabs { padding: 0 20px; }
.data-table :deep(.el-table__header-wrapper th) { background: var(--surface-muted); color: var(--text-2); font-weight: 600; }
.code-text { font-family: 'Consolas', monospace; font-weight: 600; color: #ea580c; letter-spacing: 1px; }
.masked-phone { font-variant-numeric: tabular-nums; letter-spacing: 0.3px; }
.batch-text { font-size: 12px; color: #999; font-family: 'Consolas', monospace; }
.table-footer { padding: 20px; display: flex; justify-content: flex-end; }
.empty-tip { padding: 40px 0; }
.security-alert { margin: 0 20px 16px; }

.format-hint { margin-top: 8px; font-size: 13px; line-height: 1.8; color: #666; }
.preview-section { margin-top: 16px; }
.import-progress { margin-right: 12px; color: #606266; font-size: 13px; }
.cainiao-query-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 4px; }
.cainiao-query-account { width: 180px; }
.cainiao-query-input { flex: 1 1 240px; max-width: 320px; }
.sync-agent-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 8px 12px;
  margin-bottom: 12px;
  border: 1px solid #dcdfe6;
  border-radius: 6px;
  background: #f5f7fa;
}
.sync-agent-status__body,
.sync-agent-status__actions { display: flex; align-items: center; gap: 8px; }
.sync-agent-status__label { color: #303133; font-weight: 600; }
.sync-agent-status__version { color: #909399; font-family: 'Consolas', monospace; font-size: 12px; }
.sync-agent-help { margin-bottom: 14px; }
.sync-first-use-hint { margin: 4px 0 12px; }
.sync-enriched-files {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  color: var(--text-2);
  font-size: 13px;
}
.sync-automation-layout {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr);
  gap: 22px;
  border-top: 1px solid #e4e7ed;
  border-bottom: 1px solid #e4e7ed;
}
.sync-accounts-section { min-width: 0; padding: 18px 0; }
.sync-automation-panel { padding: 18px 0 18px 20px; border-left: 1px solid #e4e7ed; }
.sync-panel-section + .sync-panel-section { margin-top: 22px; padding-top: 18px; border-top: 1px solid #e4e7ed; }
.sync-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
.sync-section-head h3 { margin: 0; color: #303133; font-size: 15px; line-height: 22px; letter-spacing: 0; }
.sync-section-head span { color: #909399; font-size: 12px; }
.sync-section-head--compact { align-items: flex-start; }
.sync-login-credentials {
  display: grid;
  grid-template-columns: minmax(130px, 0.8fr) minmax(130px, 1fr) auto;
  gap: 10px 16px;
  align-items: center;
  padding: 10px 12px;
  margin-bottom: 14px;
  border: 1px solid #ebeef5;
  border-radius: 6px;
  background: #f5f7fa;
}
.sync-login-credential { display: grid; gap: 2px; min-width: 0; }
.sync-login-credential span { color: #909399; font-size: 12px; line-height: 18px; }
.sync-login-credential strong {
  overflow-wrap: anywhere;
  color: #303133;
  font: 600 13px/20px 'Consolas', monospace;
}
.sync-account-list { border-top: 1px solid #ebeef5; }
.sync-account-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  min-height: 76px;
  padding: 12px 0;
  border-bottom: 1px solid #ebeef5;
}
.sync-account-main { min-width: 0; }
.sync-account-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sync-account-title strong { overflow: hidden; color: #303133; font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
.sync-account-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; color: #909399; font-size: 12px; line-height: 18px; }
.sync-account-actions { display: grid; grid-template-columns: 34px 76px 32px 32px; gap: 6px; align-items: center; }
.sync-account-actions .el-button + .el-button { margin-left: 0; }
.sync-device-id { margin: 6px 0 8px; overflow-wrap: anywhere; color: #606266; font: 12px/18px 'Consolas', monospace; }
.sync-last-run { margin-bottom: 10px; color: #606266; font-size: 12px; line-height: 18px; }
.sync-schedule-form :deep(.el-form-item) { margin-bottom: 12px; }
.sync-manual-section { padding-top: 18px; }
.sync-progress-alert { margin-top: 14px; }

.table-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 4px 0 14px;
}

.table-toolbar-tip {
  font-size: 13px;
  color: #f56c6c;
}
.column-toggle-btn { margin-left: auto; }
.column-setting-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.column-setting .el-checkbox-group { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 12px; }

@media (max-width: 640px) {
  .page-content { padding: 12px; }
  .cainiao-query-account,
  .cainiao-query-input { width: 100%; max-width: none; }
  .sync-agent-status { align-items: stretch; flex-direction: column; }
  .sync-agent-status__actions { justify-content: flex-end; }
  .sync-automation-layout { grid-template-columns: minmax(0, 1fr); }
  .sync-automation-panel { padding: 18px 0; border-top: 1px solid #e4e7ed; border-left: 0; }
  .sync-login-credentials { grid-template-columns: minmax(0, 1fr); align-items: stretch; }
  .sync-login-credentials .el-button { width: 100%; margin-top: 2px; }
  .sync-account-row { grid-template-columns: minmax(0, 1fr); }
  .sync-account-actions { grid-template-columns: 34px minmax(92px, 1fr) 32px 32px; }
}
</style>
