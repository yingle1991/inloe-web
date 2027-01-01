<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ISSUER_MOCK, getReview, getRuleResults, getSummary, listReviews, registerExport } from '../../api/issuer'

const rows = ref([])
const summary = ref(null)
const ruleResults = ref([])
const loading = ref(true)
const exporting = ref(false)
const RESULT = {
  hit: { label: '命中', type: 'danger' },
  pass: { label: '已查无命中', type: 'success' },
  na: { label: '不适用', type: 'info' },
  unjudged: { label: '未判定', type: 'warning' },
  skipped: { label: '停用跳过', type: 'info' },
}

onMounted(async () => {
  try {
    rows.value = (await listReviews()).list
    const first = rows.value.find((r) => r.status !== 'void') || rows.value[0]
    if (first) {
      summary.value = await getSummary(first.reviewId)
      const runId = ISSUER_MOCK ? 'run_001_r1' : (await getReview(first.reviewId))?.currentRun?.runId
      if (runId) ruleResults.value = (await getRuleResults(runId)).list
    }
  } finally {
    loading.value = false
  }
})

async function exportArchive() {
  exporting.value = true
  try {
    await registerExport(summary.value.reviewId, 'ARCHIVE', '轨迹归档')
    ElMessage.success(ISSUER_MOCK ? '导出已登记（mock），全页只读' : '导出已登记，全页只读')
  } catch (e) { ElMessage.error(e.message || '导出登记失败') } finally { exporting.value = false }
}
</script>

<template>
  <div v-loading="loading">
    <el-alert title="轨迹查询全页只读：无改状态入口，防轨迹被事后修饰" type="info" show-icon :closable="false" style="margin-bottom: 16px" />
    <el-card style="margin-bottom: 16px">
      <template #header>
        <span>历史审查轨迹</span>
        <el-button size="small" type="primary" style="float: right" :loading="exporting" :disabled="exporting||!summary" @click="exportArchive">导出轨迹包</el-button>
      </template>
      <el-table :data="rows" empty-text="暂无轨迹">
        <el-table-column prop="projectName" label="项目" />
        <el-table-column prop="statusLabel" label="状态" width="110" />
        <el-table-column prop="overallConclusionLabel" label="总体结论" width="210" />
        <el-table-column prop="unclosedCount" label="未闭环" width="90" />
        <el-table-column prop="updatedAt" label="更新时间" width="200" />
      </el-table>
    </el-card>

    <el-card v-if="summary" style="margin-bottom: 16px">
      <template #header>会签摘要 / 审计摘要</template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="项目">{{ summary.projectName }}</el-descriptions-item>
        <el-descriptions-item label="文件哈希">{{ summary.documentHash }}</el-descriptions-item>
        <el-descriptions-item label="规则库版本">{{ summary.ruleReleaseLabel }}</el-descriptions-item>
        <el-descriptions-item label="总体结论">{{ summary.overallConclusionLabel }}</el-descriptions-item>
        <el-descriptions-item label="未闭环 / 已整改">{{ summary.unclosedCount }} / {{ summary.rectifiedCount }}</el-descriptions-item>
        <el-descriptions-item label="导出记录">
          <div v-for="(e, i) in summary.exports" :key="i">{{ e.exportedBy }} · {{ e.format }} · {{ e.purpose }} · {{ e.exportedAt }}</div>
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card>
      <template #header>逐条规则结果（证明查过）</template>
      <el-table :data="ruleResults">
        <el-table-column prop="ruleId" label="规则" width="90" />
        <el-table-column prop="ruleName" label="名称" />
        <el-table-column label="结果" width="140">
          <template #default="{ row }">
            <el-tag :type="RESULT[row.result].type" size="small">{{ RESULT[row.result].label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="原因" />
      </el-table>
    </el-card>
  </div>
</template>
