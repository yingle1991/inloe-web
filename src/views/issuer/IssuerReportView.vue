<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  ISSUER_MOCK,
  confirmFinding,
  downloadReportCsv,
  getFindingEvents,
  getFindings,
  getReview,
  rectifyFinding,
  registerExport,
} from '../../api/issuer'
import { CONFIRM, DISPOSITION, JUDGE, RECTIFY, RISK, THRESHOLD } from './labels'

const route = useRoute()
const router = useRouter()
const review = ref(null)
const findings = ref([])
const loading = ref(true)
const loadError = ref('')
const onlyUnclosed = ref(false)
const drawer = ref(false)
const current = ref(null)
const events = ref([])
const confirmAction = ref('ACCEPT')
const confirmReason = ref('')
const acting = ref('')

onMounted(async () => {
  try {
    review.value = await getReview(route.params.id)
    findings.value = (await getFindings(route.params.id)).list
  } catch (e) {
    loadError.value = e.status === 404 ? '审查不存在或接口尚未就绪（404）' : e.message || '报告加载失败'
  } finally {
    loading.value = false
  }
})

const groups = computed(() => {
  const list = onlyUnclosed.value
    ? findings.value.filter((f) => !f.confirmAction || (f.confirmAction === 'ACCEPT' && f.rectifyStatus !== 'DONE'))
    : findings.value
  return Object.keys(DISPOSITION)
    .sort((a, b) => DISPOSITION[a].order - DISPOSITION[b].order)
    .map((key) => ({ key, ...DISPOSITION[key], items: list.filter((f) => f.disposition === key) }))
    .filter((g) => g.items.length)
})

async function openDetail(f) {
  acting.value = 'detail-' + f.findingId
  current.value = f
  confirmAction.value = f.confirmAction || 'ACCEPT'
  confirmReason.value = ''
  drawer.value = true
  try { events.value = (await getFindingEvents(f.findingId)).events } catch (e) { ElMessage.error(e.message || '轨迹加载失败') } finally { acting.value = '' }
}

const canConfirm = computed(
  () => current.value && !current.value.confirmAction && review.value?.confirmPolicy?.currentUserCanConfirm !== false,
)

async function submitConfirm() {
  if (confirmAction.value !== 'ACCEPT' && !confirmReason.value.trim()) {
    return ElMessage.warning(confirmAction.value === 'REJECT' ? '驳回须填写理由' : '说明保留须填写说明')
  }
  acting.value = 'confirm'
  try {
    const updated = await confirmFinding(current.value.findingId, confirmAction.value, confirmReason.value, current.value.version)
    Object.assign(current.value, updated)
    ElMessage.success('确认已记录')
  } catch (e) { ElMessage.error(e.message || '确认失败') } finally { acting.value = '' }
}

async function submitRectify(status) {
  acting.value = 'rectify-' + status
  try {
    const updated = await rectifyFinding(current.value.findingId, status, undefined, current.value.version)
    Object.assign(current.value, updated)
    ElMessage.success('整改状态已更新')
  } catch (e) { ElMessage.error(e.message || '更新失败') } finally { acting.value = '' }
}

async function exportCsv() {
  acting.value = 'export'
  try { await exportCsvInner() } finally { acting.value = '' }
}
async function exportCsvInner() {
  if (!ISSUER_MOCK) {
    try {
      await downloadReportCsv(route.params.id)
      await registerExport(route.params.id, 'CSV', '报告导出')
      ElMessage.success('已导出并登记')
    } catch (e) {
      ElMessage.error(e.message || '导出失败')
    }
    return
  }
  const head = '规则编号,规则名称,处置档,原等级,判定类型,阈值属性,定位,实测值,阈值,确认状态,整改状态\n'
  const rows = findings.value
    .map((f) =>
      [f.ruleId, f.ruleName, DISPOSITION[f.disposition].label, RISK[f.riskLevel].label, JUDGE[f.judgeType],
       THRESHOLD[f.thresholdKind], f.locator, f.measuredValue, f.thresholdValue,
       CONFIRM[f.confirmAction] || '待确认', RECTIFY[f.rectifyStatus]]
        .map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`)
        .join(','),
    )
    .join('\n')
  const blob = new Blob(['\ufeff' + head + rows], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `issuer-review-${route.params.id}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
  await registerExport(route.params.id, 'CSV', '报告导出')
  ElMessage.success('已导出并登记')
}
</script>

<template>
  <div v-loading="loading">
    <el-alert v-if="loadError && !review" :title="loadError" type="warning" show-icon :closable="false" />
    <template v-if="review">
      <el-alert
        :title="`${review.overallConclusionLabel} · 未闭环 ${review.summary.unclosedCount} 条 · 待确认 ${review.summary.pendingConfirmCount} 条`"
        type="error"
        show-icon
        :closable="false"
        style="margin-bottom: 16px"
      />
      <el-card style="margin-bottom: 16px">
        <template #header>
          <span>{{ review.projectName }}</span>
          <span style="float: right">
            <el-button size="small" @click="router.push(`/workbench/reviews/${route.params.id}/rectify`)">整改复审</el-button>
            <el-button size="small" type="primary" :loading="acting==='export'" :disabled="!!acting" @click="exportCsv">导出 CSV</el-button>
          </span>
        </template>
        <el-descriptions :column="3" border>
          <el-descriptions-item label="采购方式">{{ review.procurementMethodLabel }} · {{ review.categoryLabel }}</el-descriptions-item>
          <el-descriptions-item label="预算">{{ review.budgetLabel }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ review.statusLabel }}</el-descriptions-item>
          <el-descriptions-item label="文件版本">{{ review.currentDocument.fileName }} v{{ review.currentDocument.versionNo }}</el-descriptions-item>
          <el-descriptions-item label="文件哈希">{{ review.currentDocument.contentHash }}</el-descriptions-item>
          <el-descriptions-item label="规则库版本">{{ review.currentRun.ruleReleaseLabel }} · 第{{ review.currentRun.roundNo }}轮</el-descriptions-item>
        </el-descriptions>
        <el-alert :title="review.currentRun.coverage.declaration" type="info" :closable="false" style="margin-top: 12px" />
        <el-alert v-if="review.currentRun.coverage.externalDataWarnings?.length"
          :title="`C 类未判定-需外部数据预警 ${review.currentRun.coverage.externalDataWarnings.length} 条（不算通过/命中，外部数据接入前请人工核查）`"
          type="warning" :closable="false" show-icon style="margin-top: 8px">
          <ul class="c-warnings">
            <li v-for="(w, i) in review.currentRun.coverage.externalDataWarnings" :key="i">{{ w }}</li>
          </ul>
        </el-alert>
        <el-alert v-if="review.currentRun.coverage.modelCalls"
          :title="`模型调用计量：${review.currentRun.coverage.modelCalls.summaryLine}`"
          type="info" :closable="false" show-icon style="margin-top: 8px" />
        <el-alert v-else title="模型调用计量：本轮为计量上线前轮次，未计量（不估算）"
          type="info" :closable="false" style="margin-top: 8px" />
        <div class="summary">
          <el-tag v-for="(v, k) in review.summary.byDisposition" :key="k" :type="DISPOSITION[k].type">
            {{ DISPOSITION[k].label }} {{ v }}
          </el-tag>
          <el-switch v-model="onlyUnclosed" active-text="只看未闭环" style="margin-left: 16px" />
        </div>
      </el-card>

      <el-card v-for="g in groups" :key="g.key" style="margin-bottom: 16px">
        <template #header>
          <el-tag :type="g.type">{{ g.label }}</el-tag>
          <span style="margin-left: 8px">{{ g.items.length }} 条</span>
        </template>
        <div v-for="f in g.items" :key="f.findingId" class="finding" @click="openDetail(f)">
          <div class="tags">
            <el-tag :type="DISPOSITION[f.disposition].type" size="small">{{ DISPOSITION[f.disposition].label }}</el-tag>
            <el-tag :type="RISK[f.riskLevel].type" size="small">{{ RISK[f.riskLevel].label }}</el-tag>
            <el-tag size="small" type="info">{{ JUDGE[f.judgeType] }}</el-tag>
            <el-tag size="small" :type="f.thresholdKind === 'REGULATION' ? 'danger' : 'warning'" effect="plain">
              {{ THRESHOLD[f.thresholdKind] }}
            </el-tag>
            <el-tag v-if="f.suspectLabel" size="small" type="warning">{{ f.suspectLabel }}</el-tag>
          </div>
          <div class="title">{{ f.ruleId }} {{ f.ruleName }}</div>
          <div class="meta">{{ f.locator }} · 实测 {{ f.measuredValue }} / 阈值 {{ f.thresholdValue }}</div>
          <div class="meta">
            确认：{{ CONFIRM[f.confirmAction] || '待确认' }} · 整改：{{ RECTIFY[f.rectifyStatus] }}
          </div>
        </div>
      </el-card>
    </template>

    <el-drawer v-model="drawer" title="命中详情" size="560px">
      <template v-if="current">
        <h3>{{ current.ruleId }} {{ current.ruleName }}</h3>
        <p><b>定位：</b>{{ current.locator }}</p>
        <p v-if="current.evidenceQuote"><b>原文摘录：</b>{{ current.evidenceQuote }}</p>
        <p><b>命中说明：</b>{{ current.hitExplanation }}</p>
        <p><b>实测 / 阈值：</b>{{ current.measuredValue }} / {{ current.thresholdValue }}</p>
        <p><b>依据：</b></p>
        <ul>
          <li v-for="(b, i) in current.basis" :key="i">{{ b.name }}：{{ b.clause }}</li>
        </ul>
        <p><b>整改建议：</b>{{ current.suggestion }}</p>

        <el-divider>逐条确认</el-divider>
        <el-alert
          v-if="review?.confirmPolicy && !review.confirmPolicy.currentUserCanConfirm && !current.confirmAction"
          :title="review.confirmPolicy.cannotConfirmReason"
          type="warning"
          :closable="false"
          style="margin-bottom: 12px"
        />
        <template v-if="!current.confirmAction">
          <el-radio-group v-model="confirmAction" :disabled="!canConfirm">
            <el-radio-button value="ACCEPT">采纳</el-radio-button>
            <el-radio-button value="REJECT">驳回（误报）</el-radio-button>
            <el-radio-button value="KEEP_WITH_REASON">说明保留</el-radio-button>
          </el-radio-group>
          <el-input
            v-model="confirmReason"
            type="textarea"
            :rows="3"
            :placeholder="confirmAction === 'ACCEPT' ? '处置意见（选填）' : '理由必填，将沉淀为误报/未闭环数据'"
            style="margin: 12px 0"
          />
          <el-button type="primary" :disabled="!canConfirm||!!acting" :loading="acting==='confirm'" @click="submitConfirm">提交确认</el-button>
        </template>
        <el-descriptions v-else :column="1" border>
          <el-descriptions-item label="确认结果">{{ CONFIRM[current.confirmAction] }}</el-descriptions-item>
          <el-descriptions-item label="确认人">{{ current.confirmBy }} · {{ current.confirmAt }}</el-descriptions-item>
          <el-descriptions-item label="理由">{{ current.confirmReason || '—' }}</el-descriptions-item>
        </el-descriptions>

        <template v-if="current.confirmAction === 'ACCEPT'">
          <el-divider>整改跟踪</el-divider>
          <p>当前状态：{{ RECTIFY[current.rectifyStatus] }}</p>
          <el-button size="small" :loading="acting==='rectify-IN_PROGRESS'" :disabled="!!acting" @click="submitRectify('IN_PROGRESS')">标整改中</el-button>
          <el-button size="small" type="success" :loading="acting==='rectify-DONE'" :disabled="!!acting" @click="submitRectify('DONE')">标已整改</el-button>
          <el-button size="small" :loading="acting==='rectify-PARTIAL'" :disabled="!!acting" @click="submitRectify('PARTIAL')">部分整改</el-button>
        </template>

        <el-divider>事件流水</el-divider>
        <el-timeline>
          <el-timeline-item v-for="e in events" :key="e.eventId" :timestamp="e.at">
            {{ e.actionLabel }} · {{ e.operator }}<span v-if="e.reason">：{{ e.reason }}</span>
          </el-timeline-item>
        </el-timeline>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped>
.summary { margin-top: 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.finding { padding: 12px 0; border-bottom: 1px solid #ebeef5; cursor: pointer; }
.finding:hover { background: #f5f7fa; }
.tags { display: flex; gap: 6px; flex-wrap: wrap; }
.title { font-weight: 600; margin: 6px 0 4px; }
.meta { color: #606266; font-size: 13px; }
.c-warnings { margin: 6px 0 0; padding-left: 18px; font-size: 12.5px; line-height: 1.7; }
</style>
