<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  CATEGORIES,
  ISSUER_MOCK,
  PROCUREMENT_METHODS,
  bindReviewDocument,
  createProject,
  createReview,
  createRun,
  getFacts,
  listProjectDocuments,
  listProjects,
  updateFact,
  uploadProjectDocument,
} from '../../api/issuer'

const route = useRoute()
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

// 所属招标项目（阶段2：一个项目一个入口，审查复用项目已解析的招标文件）
const projects = ref([])
const projectsLoading = ref(false)
const projectId = ref('')
const showCreate = ref(false)
const newProject = ref({ name: '', code: '', buyer: '' })
const creatingProject = ref(false)

const docs = ref([])
const docsLoading = ref(false)
const selectedDocId = ref('')
const showUpload = ref(false)
const fileName = ref('')
const file = ref(null)

const facts = ref([])
const reviewId = ref('')
const runId = ref('')
const submitting = ref(false)
const corrected = ref(false)

const hasParsed = computed(() => docs.value.some((d) => d.parseStatus === 'PARSED' && (d.blockCount ?? 0) > 0))
const selectedProject = computed(() => projects.value.find((p) => p.projectId === projectId.value) || null)

function parseLabel(row) {
  if (row.parseStatus === 'PARSED') return { text: '已解析', type: 'success' }
  if (row.parseStatus === 'PARSING') return { text: '解析中', type: 'warning' }
  if (row.parseStatus === 'FAILED') return { text: '解析失败', type: 'danger' }
  return { text: row.parseStatus || '—', type: 'info' }
}

async function loadProjects() {
  projectsLoading.value = true
  try {
    projects.value = (await listProjects()).list || []
    const q = route.query.projectId
    if (q) {
      projectId.value = String(q)
      onProjectChange(projectId.value)
    }
  } catch (e) {
    ElMessage.error(e.message || '项目列表加载失败')
  } finally {
    projectsLoading.value = false
  }
}
onMounted(loadProjects)

function onProjectChange(id) {
  const p = projects.value.find((x) => x.projectId === id)
  if (p) form.value.projectName = p.name
  selectedDocId.value = ''
  file.value = null
  fileName.value = ''
  showUpload.value = false
  loadDocs()
}

async function loadDocs() {
  if (!projectId.value) return
  docsLoading.value = true
  selectedDocId.value = ''
  try {
    docs.value = (await listProjectDocuments(projectId.value, 'tender')).list || []
    const parsed = docs.value.find((d) => d.parseStatus === 'PARSED' && (d.blockCount ?? 0) > 0)
    if (parsed) {
      selectedDocId.value = parsed.documentId
      showUpload.value = false
    } else {
      showUpload.value = true
    }
  } catch (e) {
    ElMessage.error(e.message || '项目文件加载失败')
    docs.value = []
    showUpload.value = true
  } finally {
    docsLoading.value = false
  }
}

async function createNewProject() {
  if (!newProject.value.name.trim()) return ElMessage.warning('项目名称必填')
  creatingProject.value = true
  try {
    const created = await createProject({
      name: newProject.value.name.trim(),
      code: newProject.value.code.trim(),
      buyer: newProject.value.buyer.trim(),
      bidderRole: 'TENDERER',
    })
    projects.value.unshift(created)
    projectId.value = created.projectId
    onProjectChange(created.projectId)
    showCreate.value = false
    newProject.value = { name: '', code: '', buyer: '' }
    ElMessage.success('招标项目已创建')
  } catch (e) {
    ElMessage.error(e.message || '创建项目失败')
  } finally {
    creatingProject.value = false
  }
}

function onFileChange(uploadFile) {
  file.value = uploadFile.raw
  fileName.value = uploadFile.name || uploadFile.raw?.name || ''
}

function onDocRow(row) {
  if (row && row.parseStatus === 'PARSED' && (row.blockCount ?? 0) > 0) {
    selectedDocId.value = row.documentId
  }
}

async function next() {
  if (step.value === 0) {
    if (!projectId.value) return ElMessage.warning('请选择所属招标项目')
    if (!form.value.projectName.trim()) return ElMessage.warning('审查名称必填')
    step.value = 1
    return
  }
  if (step.value !== 1) return
  submitting.value = true
  try {
    let docId = selectedDocId.value
    if (file.value) {
      const uploaded = await uploadProjectDocument(projectId.value, file.value, { kind: 'tender' })
      if ((uploaded.parseStatus && uploaded.parseStatus !== 'PARSED') || (uploaded.blockCount ?? 0) <= 0) {
        ElMessage.error(uploaded.parseError || '招标文件解析未完成，请检查文件后重试')
        return
      }
      docId = uploaded.documentId
      await loadDocs()
      selectedDocId.value = docId
    } else if (!docId) {
      ElMessage.warning('请选择项目已解析的招标文件版本，或上传新的招标文件')
      return
    } else {
      const selected = docs.value.find((d) => d.documentId === docId)
      if (!selected || selected.parseStatus !== 'PARSED' || (selected.blockCount ?? 0) <= 0) {
        ElMessage.warning('所选文件尚未解析完成，请重新上传或选择已解析版本')
        return
      }
    }
    // 真实流程：建审查（挂项目）→ 绑定项目已解析文件（不重复上传解析）→ 发起审查轮次 → 拉关键字段
    const review = await createReview({
      projectId: projectId.value,
      projectName: form.value.projectName.trim(),
      procurementMethod: form.value.procurementMethod,
      category: form.value.category,
      budgetAmount: form.value.budgetWan ? Math.round(form.value.budgetWan * 10000) : null,
      publishDate: form.value.publishDate || null,
      bidDeadline: form.value.bidDeadline || null,
    })
    reviewId.value = review.reviewId
    await bindReviewDocument(reviewId.value, docId)
    const run = await createRun(reviewId.value, { documentId: docId })
    runId.value = run.runId
    facts.value = (await getFacts(runId.value)).facts || []
    step.value = 2
  } catch (e) {
    ElMessage.error(e.message || '创建审查失败，请重试')
  } finally {
    submitting.value = false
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
      <el-step title="选项目填元数据" />
      <el-step title="确认招标文件" />
      <el-step title="字段核对" />
      <el-step title="发起审查" />
    </el-steps>

    <el-form v-if="step === 0" label-width="140px" style="max-width: 720px">
      <el-form-item label="所属招标项目" required>
        <div class="project-row">
          <el-select
            v-model="projectId"
            filterable
            :loading="projectsLoading"
            placeholder="选择已创建的招标项目"
            style="flex: 1"
            @change="onProjectChange"
          >
            <el-option v-for="p in projects" :key="p.projectId" :label="p.name" :value="p.projectId">
              <span>{{ p.name }}</span>
              <span v-if="p.code" class="opt-sub">{{ p.code }}</span>
            </el-option>
          </el-select>
          <el-button link type="primary" @click="showCreate = !showCreate">
            {{ showCreate ? '收起新建' : '没有项目？新建' }}
          </el-button>
        </div>
        <div v-if="selectedProject" class="hint">
          项目编号：{{ selectedProject.code || '—' }}　采购单位：{{ selectedProject.buyer || '—' }}
        </div>
      </el-form-item>

      <el-form-item v-if="showCreate" label="新建招标项目" required>
        <div class="create-box">
          <el-input v-model="newProject.name" placeholder="项目名称，如：某单位信息化设备采购项目" />
          <div class="create-row">
            <el-input v-model="newProject.code" placeholder="项目编号（选填）" />
            <el-input v-model="newProject.buyer" placeholder="采购单位（选填）" />
            <el-button type="primary" :loading="creatingProject" @click="createNewProject">创建并选中</el-button>
          </div>
        </div>
      </el-form-item>

      <el-form-item label="审查名称" required>
        <el-input v-model="form.projectName" placeholder="默认同项目名称，可修改" />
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
      <el-alert
        type="info"
        :closable="false"
        show-icon
        style="margin-bottom: 16px"
        title="直接复用项目已上传解析的招标文件，无需为审查重复上传"
      />
      <div v-loading="docsLoading">
        <div class="doc-head">
          <span>项目招标文件版本</span>
          <el-button v-if="hasParsed && !showUpload" link type="primary" @click="showUpload = true">上传新的招标文件版本</el-button>
        </div>
        <el-table
          v-if="docs.length"
          :data="docs"
          highlight-current-row
          style="width: 100%; margin-bottom: 16px"
          @current-change="onDocRow"
        >
          <el-table-column width="50">
            <template #default="{ row }">
              <el-radio
                v-model="selectedDocId"
                :value="row.documentId"
                :disabled="row.parseStatus !== 'PARSED' || (row.blockCount ?? 0) <= 0"
              >&nbsp;</el-radio>
            </template>
          </el-table-column>
          <el-table-column prop="filename" label="文件名" min-width="220" />
          <el-table-column prop="version" label="版本" width="100">
            <template #default="{ row }">{{ row.version || '—' }}</template>
          </el-table-column>
          <el-table-column label="解析状态" width="110">
            <template #default="{ row }">
              <el-tag :type="parseLabel(row).type" size="small">{{ parseLabel(row).text }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="blockCount" label="文本块" width="90" />
          <el-table-column prop="createdAt" label="上传时间" min-width="170" />
        </el-table>
        <el-alert
          v-else-if="!docsLoading"
          type="warning"
          :closable="false"
          show-icon
          style="margin-bottom: 16px"
          title="该项目还没有招标文件，请上传一次，审查、条款解析等都会复用这份文件"
        />
      </div>

      <div v-if="showUpload">
        <el-alert title="支持 DOCX/PDF/XLSX；旧 .doc 与扫描件暂不支持（无 OCR）" type="warning" show-icon :closable="false" style="margin-bottom: 16px" />
        <el-upload drag :auto-upload="false" :show-file-list="false" :on-change="onFileChange" accept=".docx,.pdf,.xlsx">
          <div>拖拽招标文件到此处，或点击选择</div>
          <div v-if="fileName" class="file">已选：{{ fileName }}</div>
        </el-upload>
        <el-button v-if="hasParsed" link type="primary" style="margin-top: 8px" @click="showUpload = false">取消上传，使用已有解析版本</el-button>
      </div>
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
.project-row { display: flex; gap: 12px; width: 100%; align-items: center; }
.opt-sub { margin-left: 8px; color: #909399; font-size: 12px; }
.create-box { width: 100%; display: flex; flex-direction: column; gap: 8px; }
.create-row { display: flex; gap: 8px; }
.doc-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; font-weight: 500; }
</style>
