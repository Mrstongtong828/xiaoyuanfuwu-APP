<template>
  <div class="dashboard-page">
    <div class="page-content">
      <PageHead title="运营工作台" subtitle="校园生活服务平台 · 周一，2026 年 8 月 3 日">
        <template #buttons>
          <el-button
            class="quiet-button theme-toggle"
            :icon="isDark ? Sunny : Moon"
            :title="isDark ? '切换浅色模式' : '切换深色模式'"
            @click="toggleTheme"
          >
            {{ isDark ? '浅色' : '深色' }}
          </el-button>
          <el-button class="quiet-button" :loading="refreshing" :icon="Refresh" @click="refreshData">
            刷新数据
          </el-button>
          <el-button type="primary" :icon="DataAnalysis">查看报表</el-button>
        </template>
      </PageHead>

      <section class="workspace-intro td-fade-inUp">
        <div>
          <span class="eyebrow">LIVE OPERATIONS / 09:41</span>
          <h2>今天的校园服务，运行得怎么样？</h2>
          <p>订单、用户和待处理事项都在这里。先看变化，再决定要不要介入。</p>
        </div>
        <div class="workspace-status"><i></i>系统运行正常 <span>·</span> 数据每 5 分钟更新</div>
      </section>

      <section class="stat-cards" aria-label="关键指标">
        <article v-for="(card, index) in statCards" :key="card.key" class="stat-card td-card-enter td-hoverable" :class="`td-stagger-${index + 1}`">
          <div class="stat-card-top">
            <span class="stat-label">{{ card.label }}</span>
            <span class="stat-kicker">{{ card.kicker }}</span>
          </div>
          <div class="stat-value-row">
            <strong class="stat-value">{{ overview.cards?.[card.key] ?? 0 }}</strong>
            <span class="stat-delta" :class="{ negative: card.negative }">{{ card.delta }}</span>
          </div>
          <div class="stat-foot"><span>{{ card.note }}</span><span class="stat-mark" :style="{ background: card.color }"></span></div>
        </article>
      </section>

      <section class="content-grid">
        <article class="panel trend-panel td-card-enter td-stagger-3">
          <div class="panel-heading">
            <div><span class="panel-eyebrow">ACTIVITY</span><h3>业务趋势</h3></div>
            <div class="panel-actions"><span class="panel-caption">近 7 日</span><el-button text :icon="MoreFilled" aria-label="更多趋势操作" /></div>
          </div>
          <div class="legend">
            <span v-for="s in series" :key="s.name" class="legend-item"><i :style="{ background: s.color }"></i>{{ s.name }}</span>
          </div>
          <div class="chart-slot">
            <div ref="trendChartRef" class="trend-chart" role="img" aria-label="近 7 日各业务订单趋势柱状图"></div>
            <div v-if="!hasTrendData" class="chart-empty">暂无近 7 日业务数据</div>
          </div>
        </article>

        <article class="panel activity-panel td-card-enter td-stagger-4">
          <div class="panel-heading"><div><span class="panel-eyebrow">RECENT</span><h3>最近动态</h3></div><el-button text>查看全部</el-button></div>
          <div class="activity-list">
            <div v-for="item in activities" :key="item.time" class="activity-item td-list-enter">
              <span class="activity-dot" :class="item.tone"></span>
              <div class="activity-copy"><strong>{{ item.title }}</strong><span>{{ item.detail }}</span></div>
              <time>{{ item.time }}</time>
            </div>
          </div>
          <div class="activity-footer"><span>还有 6 项待处理</span><el-button text type="primary">去处理 <el-icon><ArrowRight /></el-icon></el-button></div>
        </article>
      </section>

      <section class="lower-grid">
        <article class="panel ratio-panel td-card-enter td-stagger-5">
          <div class="panel-heading"><div><span class="panel-eyebrow">MIX</span><h3>业务量占比</h3></div><span class="panel-caption">累计 {{ ratioTotal }} 单 · 点击图例可切换</span></div>
          <div class="chart-slot">
            <div ref="ratioChartRef" class="ratio-chart" role="img" aria-label="各业务累计订单占比环形图"></div>
            <div v-if="!hasRatioData" class="chart-empty">暂无业务占比数据</div>
          </div>
        </article>

        <article class="panel note-panel td-card-enter td-stagger-6">
          <div class="panel-heading"><div><span class="panel-eyebrow">FOCUS</span><h3>今日关注</h3></div><span class="focus-badge">3 条提醒</span></div>
          <div class="focus-list">
            <div class="focus-item"><span class="focus-index">01</span><div><strong>跑腿订单响应时间略有上升</strong><p>过去 2 小时平均等待 8 分钟，比昨日多 1.5 分钟。</p></div></div>
            <div class="focus-item"><span class="focus-index">02</span><div><strong>打印队列保持畅通</strong><p>当前 4 台设备在线，没有积压任务。</p></div></div>
          </div>
        </article>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { ArrowRight, DataAnalysis, MoreFilled, Refresh, Moon, Sunny } from '@element-plus/icons-vue'
import PageHead from '@/components/PageHead.vue'
import { getOverview } from '@/api/dashboard'

echarts.use([BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

const overview = ref({})
const refreshing = ref(false)
const trendChartRef = ref(null)
const ratioChartRef = ref(null)
let trendChart = null
let ratioChart = null
let chartResizeObserver = null

// 主题状态：与 Navbar 共用 document.documentElement.dataset.theme
const isDark = ref(document.documentElement.dataset.theme === 'dark')

const toggleTheme = () => {
  isDark.value = !isDark.value
  const theme = isDark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  localStorage.setItem('admin-theme', theme)
}

// 主题相关的图表色板
const chartTheme = computed(() => {
  if (isDark.value) {
    return {
      axisLine: '#3a3d37',
      splitLine: '#2d302b',
      axisLabel: '#858980',
      tooltipBg: 'rgba(34, 36, 32, 0.92)',
      tooltipText: '#f4f0e8',
      legendText: '#c3c4bc',
      legendInactive: '#5a5d56',
      pieBorder: '#222420',
    }
  }
  return {
    axisLine: '#e4e1db',
    splitLine: '#efede8',
    axisLabel: '#8e9289',
    tooltipBg: 'rgba(32, 34, 31, 0.92)',
    tooltipText: '#f4f0e8',
    legendText: '#5f635b',
    legendInactive: '#ccc',
    pieBorder: '#ffffff',
  }
})

const PALETTE = {
  secondhand: '#c76647',
  errand: '#9c7d78',
  print: '#bd9b75',
  pickup: '#7f9f92',
}

// 渐变色：每个业务两个色标，从深到浅
const GRADIENTS = [
  ['#c76647', '#e89175'],
  ['#9c7d78', '#c4a8a3'],
  ['#bd9b75', '#dcc09a'],
  ['#7f9f92', '#a8c4b8'],
]

const statCards = [
  { key: 'todayOrders', label: '今日订单', kicker: 'TODAY', delta: '+12%', note: '较昨日同期', color: PALETTE.secondhand },
  { key: 'activeUsers', label: '活跃用户', kicker: 'PEOPLE', delta: '+8%', note: '过去 24 小时', color: PALETTE.pickup },
  { key: 'secondhandVolume', label: '二手交易量', kicker: 'MARKET', delta: '+16%', note: '本周累计', color: PALETTE.print },
  { key: 'errandOrders', label: '跑腿订单', kicker: 'ERRANDS', delta: '−4%', note: '待处理 8 单', color: PALETTE.errand, negative: true },
]

const activities = [
  { title: '新增二手商品 18 件', detail: '来自 12 位用户', time: '10:24', tone: 'coral' },
  { title: '跑腿订单已完成 12 单', detail: '平均响应 6 分钟', time: '09:48', tone: 'sage' },
  { title: '打印队列处理完毕', detail: '4 台设备保持在线', time: '09:12', tone: 'sand' },
]

const series = computed(() => [
  { name: '二手', color: PALETTE.secondhand, data: overview.value.trends?.secondhand || [] },
  { name: '跑腿', color: PALETTE.errand, data: overview.value.trends?.errand || [] },
  { name: '打印', color: PALETTE.print, data: overview.value.trends?.print || [] },
  { name: '取件', color: PALETTE.pickup, data: overview.value.trends?.pickup || [] },
])

const trends = computed(() => overview.value.trends || { dates: [] })
const hasTrendData = computed(() => series.value.some((item) => item.data.some((value) => Number(value) > 0)))

const ratioList = computed(() => {
  const raw = overview.value.categoryRatio || []
  const total = raw.reduce((sum, item) => sum + item.value, 0) || 1
  const colors = [PALETTE.secondhand, PALETTE.errand, PALETTE.print, PALETTE.pickup]
  return raw.map((item, index) => ({ ...item, percent: Math.round((item.value / total) * 100), color: colors[index % colors.length] }))
})
const ratioTotal = computed(() => (overview.value.categoryRatio || []).reduce((sum, item) => sum + item.value, 0))
const hasRatioData = computed(() => ratioTotal.value > 0)

function renderTrendChart() {
  if (!trendChartRef.value) return
  if (!trendChart) {
    trendChart = echarts.init(trendChartRef.value)
  }
  const ct = chartTheme.value
  trendChart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: ct.tooltipBg,
      borderWidth: 0,
      textStyle: { color: ct.tooltipText, fontSize: 12 },
      extraCssText: 'border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.18);',
    },
    grid: { left: 36, right: 12, top: 8, bottom: 28 },
    xAxis: {
      type: 'category',
      data: trends.value.dates,
      axisLine: { lineStyle: { color: ct.axisLine } },
      axisTick: { show: false },
      axisLabel: { color: ct.axisLabel, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: ct.splitLine, type: 'dashed' } },
      axisLabel: { color: ct.axisLabel, fontSize: 11 },
    },
    series: series.value.map((s) => ({
      name: s.name,
      type: 'bar',
      data: s.data,
      itemStyle: { color: s.color, borderRadius: [3, 3, 0, 0] },
      barMaxWidth: 18,
      emphasis: { itemStyle: { opacity: 1, shadowBlur: 8, shadowColor: 'rgba(0,0,0,0.12)' } },
    })),
  })
}

function renderRatioChart() {
  if (!ratioChartRef.value) return
  if (!ratioChart) {
    ratioChart = echarts.init(ratioChartRef.value)
  }
  const ct = chartTheme.value
  ratioChart.setOption({
    tooltip: {
      trigger: 'item',
      backgroundColor: ct.tooltipBg,
      borderWidth: 0,
      textStyle: { color: ct.tooltipText, fontSize: 12 },
      extraCssText: 'border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.18);',
      formatter: '{b}: {c} 单 ({d}%)',
    },
    legend: {
      bottom: 0,
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 16,
      textStyle: { color: ct.legendText, fontSize: 12 },
      inactiveColor: ct.legendInactive,
    },
    series: [
      {
        type: 'pie',
        radius: ['48%', '72%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: false,
        itemStyle: { borderRadius: 6, borderColor: ct.pieBorder, borderWidth: 2 },
        label: { show: false },
        labelLine: { show: false },
        emphasis: {
          scale: true,
          scaleSize: 6,
          itemStyle: { shadowBlur: 16, shadowColor: 'rgba(0,0,0,0.14)' },
        },
        data: ratioList.value.map((item, i) => {
          const [c1, c2] = GRADIENTS[i % GRADIENTS.length]
          return {
            name: item.name,
            value: item.value,
            itemStyle: {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 1, y2: 1,
                colorStops: [
                  { offset: 0, color: c1 },
                  { offset: 1, color: c2 },
                ],
              },
            },
          }
        }),
      },
    ],
  })
}

function resizeCharts() {
  trendChart?.resize()
  ratioChart?.resize()
}

const fetchData = async () => {
  const response = await getOverview()
  overview.value = response.data
}

const refreshData = async () => {
  refreshing.value = true
  try {
    await fetchData()
  } finally {
    refreshing.value = false
  }
}

watch(overview, () => {
  nextTick(() => {
    renderTrendChart()
    renderRatioChart()
  })
}, { deep: true })

// 主题切换时重新渲染图表，让 ECharts 颜色跟随主题
watch(isDark, () => {
  nextTick(() => {
    renderTrendChart()
    renderRatioChart()
  })
})

onMounted(async () => {
  await fetchData()
  await nextTick()
  renderTrendChart()
  renderRatioChart()
  chartResizeObserver = new ResizeObserver(resizeCharts)
  chartResizeObserver.observe(trendChartRef.value)
  chartResizeObserver.observe(ratioChartRef.value)
})

onBeforeUnmount(() => {
  chartResizeObserver?.disconnect()
  trendChart?.dispose()
  ratioChart?.dispose()
})
</script>

<style lang="scss" scoped>
.dashboard-page { min-height: 100%; }
.page-content { padding: 0 24px 36px; }

.workspace-intro {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 28px 4px 22px;
}
.eyebrow, .panel-eyebrow { display: block; color: var(--accent); font-size: 10px; letter-spacing: .14em; text-transform: uppercase; }
.workspace-intro h2 { margin: 8px 0 7px; font: 500 28px/1.18 Georgia, 'Songti SC', serif; letter-spacing: -.025em; color: var(--text-1); }
.workspace-intro p { margin: 0; color: var(--text-2); font-size: 13px; }
.workspace-status { display: inline-flex; align-items: center; gap: 8px; padding: 8px 11px; border: 1px solid var(--line); border-radius: 999px; color: var(--text-2); font-size: 11px; white-space: nowrap; }
.workspace-status i { width: 7px; height: 7px; border-radius: 50%; background: var(--success); box-shadow: 0 0 0 4px color-mix(in srgb, var(--success) 14%, transparent); }
.workspace-status span { color: var(--text-3); }

.stat-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 13px; }
.stat-card { padding: 17px 18px 14px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-soft); }
.stat-card-top, .stat-foot, .stat-value-row { display: flex; align-items: center; justify-content: space-between; }
.stat-label { font-size: 12px; color: var(--text-2); }
.stat-kicker { color: var(--text-3); font: 10px ui-monospace, SFMono-Regular, Consolas, monospace; letter-spacing: .08em; }
.stat-value-row { justify-content: flex-start; gap: 10px; margin-top: 11px; }
.stat-value { color: var(--text-1); font-size: 29px; font-weight: 500; letter-spacing: -.05em; }
.stat-delta { color: var(--accent); font-size: 11px; }
.stat-delta.negative { color: var(--success); }
.stat-foot { margin-top: 12px; color: var(--text-3); font-size: 11px; }
.stat-mark { width: 28px; height: 4px; border-radius: 999px; opacity: .72; }

.content-grid, .lower-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(320px, .7fr); gap: 13px; margin-top: 13px; }
.lower-grid { grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); }
.panel { background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-soft); }
.trend-panel, .activity-panel, .ratio-panel, .note-panel { padding: 18px; }
.panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.panel-heading h3 { margin: 5px 0 0; color: var(--text-1); font-size: 15px; font-weight: 600; }
.panel-caption { color: var(--text-3); font-size: 11px; }
.panel-actions { display: flex; align-items: center; gap: 8px; }
.panel-actions :deep(.el-button), .panel-heading :deep(.el-button) { color: var(--text-2); }
.legend { display: flex; flex-wrap: wrap; gap: 13px; margin-top: 18px; }
.legend-item { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 11px; }
.legend-item i { width: 7px; height: 7px; border-radius: 50%; }
.chart-slot { position: relative; }
.trend-chart { width: 100%; height: 220px; margin-top: 10px; }
.chart-empty { position: absolute; inset: 10px 0 0; display: grid; place-items: center; color: var(--text-3); font-size: 12px; pointer-events: none; }

.activity-list { display: grid; gap: 17px; margin-top: 22px; }
.activity-item { display: grid; grid-template-columns: 14px 1fr auto; align-items: start; gap: 10px; }
.activity-dot { width: 7px; height: 7px; border-radius: 50%; margin-top: 5px; box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 12%, transparent); }
.activity-dot.coral { background: var(--accent); color: var(--accent); }.activity-dot.sage { background: var(--success); color: var(--success); }.activity-dot.sand { background: #bd9b75; color: #bd9b75; }
.activity-copy { display: grid; gap: 4px; }.activity-copy strong { color: var(--text-1); font-size: 12px; font-weight: 500; }.activity-copy span { color: var(--text-3); font-size: 11px; }
.activity-item time { color: var(--text-3); font: 10px ui-monospace, SFMono-Regular, Consolas, monospace; }
.activity-footer { display: flex; align-items: center; justify-content: space-between; margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--text-3); font-size: 11px; }
.activity-footer :deep(.el-button) { padding-right: 0; }

.ratio-chart { width: 100%; height: 240px; margin-top: 14px; }

.focus-badge { padding: 5px 8px; color: var(--accent); background: var(--accent-soft); border-radius: 999px; font-size: 10px; }
.focus-list { display: grid; gap: 15px; margin-top: 21px; }.focus-item { display: grid; grid-template-columns: 28px 1fr; gap: 11px; }.focus-index { color: var(--accent); font: 11px ui-monospace, SFMono-Regular, Consolas, monospace; }.focus-item strong { display: block; color: var(--text-1); font-size: 12px; font-weight: 500; }.focus-item p { margin: 5px 0 0; color: var(--text-3); font-size: 11px; line-height: 1.6; }
.quiet-button { color: var(--text-2); border-color: var(--line); background: transparent; }
.quiet-button:hover { color: var(--text-1); border-color: var(--line-strong); background: var(--surface-muted); }

.theme-toggle { font-weight: 500; }
.theme-toggle :deep(.el-icon) { color: var(--accent); }

@media (max-width: 1100px) { .stat-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } .content-grid, .lower-grid { grid-template-columns: 1fr; } }
@media (max-width: 680px) { .page-content { padding: 0 14px 26px; } .workspace-intro { display: block; } .workspace-status { margin-top: 16px; } .stat-cards { grid-template-columns: 1fr; } .page-content :deep(.page-head) { padding-left: 10px; padding-right: 10px; } }
</style>
