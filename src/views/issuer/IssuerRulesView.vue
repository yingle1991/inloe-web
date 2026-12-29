<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ISSUER_MOCK, getRule, listRuleReleases, listRules, toggleRule } from '../../api/issuer'
import { JUDGE, RISK } from './labels'

const rows = ref([])
const keyword = ref('')
const judgeType = ref('')
const detail = ref(null)
const drawer = ref(false)
const loading = ref(true)
const releaseLabel = ref('')

async function load() {
  loading.value = true
  try {
    rows.value = (await listRules({ keyword: keyword.value, judgeType: judgeType.value })).list
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  load()
  try {
    const releases = await listRuleReleases()
    const active = (releases.list || []).find((r) => r.status === 'ACTIVE') || releases.list?.[0]
    releaseLabel.value = active?.label || active?.versionLabel || active?.ruleReleaseId || ''
  } catch {
    releaseLabel.value = ''
  }
})

async function openDetail(row) {
  detail.value = await getRule(row.ruleId)
  drawer.value = true
}

async function onToggle(row) {
  const { value } = await ElMessageBox.prompt(
    `${row.enabled ? '停用' : '启用'}规则 ${row.ruleId} 必填理由`,
    '规则启停',
    { inputValidator: (v) => !!v?.trim() || '理由必填' },
  ).catch(() => ({}))
  if (!value) return
  await toggleRule(row.ruleId, !row.enabled, value)
  row.enabled = !row.enabled
  ElMessage.success(ISSUER_MOCK ? '已更新（mock）' : '已更新')
}
</script>

<template>
  <el-card>
    <div class="bar">
      <el-input v-model="keyword" placeholder="编号/名称搜索" clearable style="width: 240px" @keyup.enter="load" />
      <el-select v-model="judgeType" placeholder="分型" clearable style="width: 160px">
        <el-option v-for="(v, k) in JUDGE" :key="k" :label="v" :value="k" />
      </el-select>
      <el-button @click="load">查询</el-button>
      <span class="hint">当前规则版本：{{ releaseLabel || '—' }} · 规则编辑器 P1 补</span>
    </div>
    <el-table v-loading="loading" :data="rows" empty-text="暂无规则">
      <el-table-column prop="ruleId" label="编号" width="90" />
      <el-table-column prop="ruleName" label="名称" min-width="220" />
      <el-table-column prop="partLabel" label="部分" width="180" />
      <el-table-column prop="dimensionLabel" label="维度" width="110" />
      <el-table-column label="等级" width="90">
        <template #default="{ row }">
          <el-tag :type="RISK[row.riskLevel].type" size="small">{{ RISK[row.riskLevel].label }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="分型" width="120">
        <template #default="{ row }">{{ JUDGE[row.judgeType] }}</template>
      </el-table-column>
      <el-table-column label="适用方式" width="220">
        <template #default="{ row }">{{ row.applicableMethods.join('、') }}</template>
      </el-table-column>
      <el-table-column prop="basisSummary" label="依据" min-width="180" />
      <el-table-column label="启停" width="150" fixed="right">
        <template #default="{ row }">
          <el-switch :model-value="row.enabled" @change="onToggle(row)" />
          <el-button link type="primary" @click="openDetail(row)">详情</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-drawer v-model="drawer" title="规则详情" size="560px">
      <template v-if="detail">
        <h3>{{ detail.ruleId }} {{ detail.ruleName }}</h3>
        <p>{{ detail.partLabel }} · {{ detail.dimensionLabel }} · {{ JUDGE[detail.judgeType] }}</p>
        <el-divider>判定点</el-divider>
        <div v-for="c in detail.checkpoints" :key="c.checkpointId">
          <p><b>{{ c.executorLabel }}：</b>{{ c.thresholdLabel }}</p>
          <p class="hint">{{ c.editConstraint }}</p>
        </div>
        <el-divider>依据</el-divider>
        <ul><li v-for="(b, i) in detail.basis" :key="i">{{ b.name }}：{{ b.clause }}</li></ul>
        <p><b>违规示例：</b>{{ detail.violationExample }}</p>
        <p><b>整改建议模板：</b>{{ detail.suggestionTemplate }}</p>
        <p><b>样本回归：</b>正样本 {{ detail.samples.positiveCount }} / 负样本 {{ detail.samples.negativeCount }} · {{ detail.samples.lastRegression }}</p>
      </template>
    </el-drawer>
  </el-card>
</template>

<style scoped>
.bar { display: flex; gap: 12px; margin-bottom: 16px; align-items: center; flex-wrap: wrap; }
.hint { color: #909399; }
</style>
