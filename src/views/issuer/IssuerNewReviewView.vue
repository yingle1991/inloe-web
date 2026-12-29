<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  CATEGORIES,
  ISSUER_MOCK,
  PROCUREMENT_METHODS,
  createReview,
  createRun,
  getFacts,
  updateFact,
  uploadDocument,
} from '../../api/issuer'

const router = useRouter()
const step = ref(0)
// 表单传编码字段（契约 DTO），Label 只作展示；预算以万元录入、提交换算为元
const form = ref({
  projectName: '',
  procurementMethod: 'OPEN_TENDER',
  category: 'GOODS',
  budgetWan: null,
  publishDate: '',
  bidDeadline: '',
})
const fileName = ref('')
const file = ref(null)
const facts = ref([])
const reviewId = ref('')
const runId = ref('')
const submitting = ref(false)
const corrected = ref(false)

function onFile(f) {
  file.value = f
  fileName.value = f.name
  return false
}

async function next() {
  if (step.value === 0) {
    if (!form.value.projectName.trim()) return ElMessage.warning('项目名称必填')
    step.value = 1
  } else if (step.value === 1) {
    if (!fileName.value) return ElMessage.warning('请先选择采购文件')
    submitting.value = true
    try {
      // 真实流程：建任务 → 上传文件版本 → 发起审查轮次 → 拉关键字段核对
      const review = await createReview({
        projectName: form.value.projectName.trim(),
        procurementMethod: form.value.procurementMethod,
        category: form.value.category,
        budgetAmount: form.value.budgetWan ? Math.round(form.value.budgetWan * 10000) : null,
        publishDate: form.value.publishDate || null,
        bidDeadline: form.value.bidDeadline || null,
      })
      reviewId.value = review.reviewId
      const doc = await uploadDocument(reviewId.value, file.value)
      const run = await createRun(reviewId.value, doc?.documentId ? { documentId: doc.documentId } : {})
      runId.value = run.runId
      facts.value = (await getFacts(runId.value)).facts || []
      step.value = 2
    } catch (e) {
      ElMessage.error(e.message || '创建审查失败，请重试')
    } finally {
      submitting.value = false
    }
  }
}

async function correctFact(row) {
  const { value } = await ElMessageBox.prompt(
    `修正「${row.label}」（原抽取值 ${row.value}），格式：新值|修正原因`,
    '修正关键字段',
    { inputValidator: (v) => (v?.includes('|') && v.split('|')[1].trim()) || '须填新值与修正原因，以 | 分隔' },
  ).catch(() => ({}))
  if (!value) return
  const [newValue, reason] = value.split('|').map((x) => x.trim())
  try {
    await updateFact(runId.value, row.field, newValue, reason)
    row.value = newValue
    row.corrected = true
    corrected.value = true
    ElMessage.success('已修正，提交时将按修正值重跑判定')
  } catch (e) {
    ElMessage.error(e.message || '修正失败')
  }
}

async function submit() {
  submitting.value = true
  try {
    if (corrected.value && !ISSUER_MOCK) {
      // 字段修正后重跑一轮判定（原文不回写）
      await createRun(reviewId.value, {})
    }
    ElMessage.success(ISSUER_MOCK ? '审查已创建（mock），进入报告页' : '审查已发起，进入报告页')
    router.push(`/workbench/reviews/${reviewId.value}/report`)
  } catch (e) {
    ElMessage.error(e.message || '发起审查失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-card>
    <el-steps :active="step" finish-status="success" style="margin-bottom: 24px">
      <el-step title="填元数据" />
      <el-step title="上传解析" />
      <el-step title="字段核对" />
      <el-step title="发起审查" />
    </el-steps>

    <el-form v-if="step === 0" label-width="140px" style="max-width: 640px">
      <el-form-item label="项目名称" required>
        <el-input v-model="form.projectName" placeholder="如：某单位信息化设备采购项目" />
      </el-form-item>
      <el-form-item label="采购方式">
        <el-select v-model="form.procurementMethod">
          <el-option v-for="(label, code) in PROCUREMENT_METHODS" :key="code" :label="label" :value="code" />
        </el-select>
        <span class="hint">采购方式与品类决定适用规则子集</span>
      </el-form-item>
      <el-form-item label="品类">
        <el-radio-group v-model="form.category">
          <el-radio-button v-for="(label, code) in CATEGORIES" :key="code" :value="code">{{ label }}</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="预算金额（万元）"><el-input-number v-model="form.budgetWan" :min="0" :controls="false" placeholder="如：500" /></el-form-item>
      <el-form-item label="拟发布日期"><el-date-picker v-model="form.publishDate" type="date" value-format="YYYY-MM-DD" /></el-form-item>
      <el-form-item label="投标截止日期"><el-date-picker v-model="form.bidDeadline" type="date" value-format="YYYY-MM-DD" /></el-form-item>
    </el-form>

    <div v-else-if="step === 1">
      <el-alert title="支持 DOCX/PDF/XLSX；旧 .doc 与扫描件暂不支持（无 OCR）" type="warning" show-icon :closable="false" style="margin-bottom: 16px" />
      <el-upload drag :auto-upload="false" :show-file-list="false" :before-upload="onFile" accept=".docx,.pdf,.xlsx">
        <div>拖拽采购文件到此处，或点击选择</div>
        <div v-if="fileName" class="file">已选：{{ fileName }}</div>
      </el-upload>
    </div>

    <div v-else>
      <el-alert title="关键字段抽取结果：低置信度须人工核对，修正将按修正值重跑判定，原文不回写" type="info" show-icon :closable="false" style="margin-bottom: 16px" />
      <el-table :data="facts">
        <el-table-column prop="label" label="字段" width="160" />
        <el-table-column prop="value" label="抽取值" width="180" />
        <el-table-column label="置信度" width="110">
          <template #default="{ row }">
            <el-tag :type="row.confidence === 'high' ? 'success' : row.confidence === 'medium' ? 'warning' : 'danger'" size="small">
              {{ { high: '高', medium: '中', low: '低·待核对' }[row.confidence] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="evidenceLocator" label="证据定位" />
        <el-table-column label="修正" width="200">
          <template #default="{ row }">
            <span v-if="row.corrected">已修正<span v-if="row.correction">（原 {{ row.correction.originalValue }}）</span></span>
            <el-button v-else link type="primary" @click="correctFact(row)">修正</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="foot">
      <el-button v-if="step > 0" @click="step--">上一步</el-button>
      <el-button v-if="step < 2" type="primary" :loading="submitting" @click="next">下一步</el-button>
      <el-button v-else type="primary" :loading="submitting" @click="submit">确认并查看报告</el-button>
    </div>
  </el-card>
</template>

<style scoped>
.hint { margin-left: 12px; color: #909399; }
.file { margin-top: 8px; color: #409eff; }
.foot { margin-top: 24px; display: flex; gap: 12px; }
</style>
