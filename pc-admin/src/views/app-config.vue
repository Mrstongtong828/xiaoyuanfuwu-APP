<template>
  <div class="page-content">
    <div class="table-container">
      <PageHead title="新手引导配置" subtitle="隐私号关闭教程 + 标准地址前缀（数据标准化）">
        <template #buttons>
          <DataSourceBadge />
          <el-button :icon="Refresh" @click="fetchData">刷新</el-button>
        </template>
      </PageHead>

      <div v-loading="loading" class="config-pane">
        <el-alert class="config-alert" type="info" :closable="false" show-icon>
          <template #title>说明</template>
          用户在首次进入小程序时必看隐私号教程；标准地址 = 「前缀 + 楼栋 + 房间」（如：广航北区菜鸟驿站 北四 31X），用户可一键复制到各平台设为默认收货地址。
        </el-alert>

        <el-form label-width="130px" class="config-form">
          <el-form-item label="标准地址前缀">
            <el-input v-model="form.addressPrefix" placeholder="如：广航北区菜鸟驿站" maxlength="40" style="max-width: 360px" />
            <span class="form-hint">生成地址示例：{{ form.addressPrefix || '站名前缀' }} 北四 31X</span>
          </el-form-item>

          <el-form-item label="教程标题">
            <el-input v-model="form.privacyGuide.title" placeholder="如：关闭隐私号（号码保护）" maxlength="60" style="max-width: 360px" />
          </el-form-item>

          <el-form-item label="引导说明">
            <el-input v-model="form.privacyGuide.intro" type="textarea" :rows="2" maxlength="500" show-word-limit placeholder="向用户说明为何要关闭隐私号" />
          </el-form-item>

          <el-form-item label="教程视频">
            <el-input v-model="form.privacyGuide.videoUrl" placeholder="可选：https:// 视频地址，留空则不展示视频" style="max-width: 480px" />
          </el-form-item>

          <el-form-item label="平台步骤">
            <div class="platform-editor">
              <div v-for="(platform, index) in form.privacyGuide.platforms" :key="index" class="platform-row">
                <el-input v-model="platform.name" placeholder="平台名（如 淘宝）" style="width: 140px" />
                <el-input
                  v-model="platform.stepsText"
                  type="textarea"
                  :rows="3"
                  placeholder="每行一条步骤"
                />
                <el-button :icon="Delete" circle plain size="small" @click="removePlatform(index)" />
              </div>
              <el-button :icon="Plus" plain @click="addPlatform">添加平台</el-button>
            </div>
          </el-form-item>

          <el-form-item>
            <el-button type="primary" :icon="Check" :loading="saving" @click="handleSave">保存配置</el-button>
          </el-form-item>
        </el-form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { Refresh, Check, Plus, Delete } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import PageHead from '@/components/PageHead.vue'
import DataSourceBadge from '@/components/DataSourceBadge.vue'
import { getAppConfig, saveAppConfig } from '@/api/appConfig'

const EMPTY_PLATFORM = () => ({ name: '', stepsText: '' })

const loading = ref(false)
const saving = ref(false)
const form = ref({
  addressPrefix: '广航北区菜鸟驿站',
  privacyGuide: {
    title: '',
    intro: '',
    videoUrl: '',
    platforms: [EMPTY_PLATFORM()],
  },
})

function stepsToText(steps) {
  return (Array.isArray(steps) ? steps : []).join('\n')
}

function stepsFromText(text) {
  return String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8)
}

async function fetchData() {
  loading.value = true
  try {
    const res = await getAppConfig()
    const data = res.data || {}
    const guide = data.privacyGuide || {}
    form.value = {
      addressPrefix: data.addressPrefix || '广航北区菜鸟驿站',
      privacyGuide: {
        title: guide.title || '',
        intro: guide.intro || '',
        videoUrl: guide.videoUrl || '',
        platforms: (guide.platforms || []).map((p) => ({ name: p.name || '', stepsText: stepsToText(p.steps) })),
      },
    }
    if (!form.value.privacyGuide.platforms.length) form.value.privacyGuide.platforms.push(EMPTY_PLATFORM())
  } finally {
    loading.value = false
  }
}

function addPlatform() {
  form.value.privacyGuide.platforms.push(EMPTY_PLATFORM())
}

function removePlatform(index) {
  form.value.privacyGuide.platforms.splice(index, 1)
}

async function handleSave() {
  const prefix = form.value.addressPrefix.trim()
  if (!prefix) {
    ElMessage.warning('请填写标准地址前缀')
    return
  }
  const platforms = form.value.privacyGuide.platforms
    .map((p) => ({ name: String(p.name || '').trim(), steps: stepsFromText(p.stepsText) }))
    .filter((p) => p.name && p.steps.length)
  if (!platforms.length) {
    ElMessage.warning('请至少保留一个平台及对应步骤')
    return
  }
  saving.value = true
  try {
    const res = await saveAppConfig({
      addressPrefix: prefix,
      privacyGuide: {
        title: form.value.privacyGuide.title.trim(),
        intro: form.value.privacyGuide.intro.trim(),
        videoUrl: form.value.privacyGuide.videoUrl.trim(),
        platforms,
      },
    })
    ElMessage.success(res.message || '配置已保存')
    fetchData()
  } catch (err) {
    ElMessage.error(err.message || '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(fetchData)
</script>

<style lang="scss" scoped>
.page-content { padding: 24px; }
.table-container { background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05); overflow: hidden; }
.config-pane { padding: 24px; }
.config-alert { margin-bottom: 20px; }
.config-form { max-width: 820px; }
.form-hint { margin-left: 12px; font-size: 12px; color: #9ca3af; }
.platform-editor { display: flex; flex-direction: column; gap: 12px; width: 100%; }
.platform-row { display: flex; align-items: flex-start; gap: 8px; }
</style>
