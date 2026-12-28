<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  getFlowTemplate,
  isAdmin,
  listFlowTemplates,
  saveFlowTemplate,
} from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const route = useRoute()
const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const STAGE_LABELS = {
  extract: '文档解析与 OCR',
  tender: '招标评分表提取',
  bid_parse: '投标文件解析',
  scoring: '门槛核查与逐项评分',
  report: '评标报告汇总',
}

const loading = ref(false)
const detailLoading = ref(false)
const saving = ref(false)
const templates = ref([])
const selectedId = ref('')
const detail = ref(null)
const formRef = ref()

const form = reactive({
  name: '',
  description: '',
  maxItems: 10,
})
const steps = ref([])

const isBuiltIn = computed(() => Boolean(detail.value?.builtIn))
const humanGate = computed(() => detail.value?.humanGate || null)

const stageGroups = computed(() => {
  const order = Object.keys(STAGE_LABELS)
  const byKey = new Map()
  const groups = order.map((key) => {
    const group = { key, label: STAGE_LABELS[key], steps: [] }
    byKey.set(key, group)
    return group
  })
  const extra = []
  for (const step of steps.value) {
    const key = step.stage || 'other'
    let group = byKey.get(key)
    if (!group) {
      group = { key, label: step.stageLabel || key, steps: [] }
      byKey.set(key, group)
      extra.push(group)
    }
    group.steps.push(step)
  }
  return [...groups, ...extra]
})

const formRules = {
  name: [
    { required: true, message: '请输入模板名称', trigger: 'blur' },
    { max: 120, message: '模板名称最多 120 字符', trigger: 'blur' },
  ],
  description: [{ max: 500, message: '模板说明最多 500 字符', trigger: 'blur' }],
}

function applyDetail(tpl) {
  detail.value = tpl
  Object.assign(form, {
    name: tpl.builtIn ? `${tpl.name}（副本）` : tpl.name || '',
    description: tpl.description || '',
    maxItems: tpl.maxItems || 10,
  })
  steps.value = (tpl.steps || []).map((step) => ({
    agentProfile: step.agentProfile,
    label: step.label,
    stage: step.stage,
    stageLabel: STAGE_LABELS[step.stage] || step.stageLabel || step.stage,
    required: Boolean(step.required),
    fallback: step.fallback || '',
    enabled: Boolean(step.required) || step.enabled !== false,
    timeoutSeconds: step.timeoutSeconds || 300,
    timeoutMin: step.timeoutMin || 5,
    timeoutMax: step.timeoutMax || 1800,
  }))
}

async function loadList(selectId) {
  loading.value = true
  try {
    const data = await listFlowTemplates()
    templates.value = data.templates || []
    const nextId =
      selectId && templates.value.some((tpl) => tpl.templateId === selectId)
        ? selectId
        : templates.value[0]?.templateId
    if (nextId) {
      await loadDetail(nextId)
    } else {
      selectedId.value = ''
      detail.value = null
    }
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

async function loadDetail(templateId) {
  if (!templateId) return
  detailLoading.value = true
  try {
    const tpl = await getFlowTemplate(templateId)
    selectedId.value = tpl.templateId
    if (route.query.templateId !== tpl.templateId) {
      router.replace({ query: { ...route.query, templateId: tpl.templateId } })
    }
    applyDetail(tpl)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    detailLoading.value = false
  }
}

function selectTemplate(templateId) {
  if (!templateId || templateId === selectedId.value) return
  loadDetail(templateId)
}

function enabledCount(tpl) {
  const list = tpl.steps || []
  return `${list.filter((step) => step.enabled).length} / ${list.length}`
}

function updatedText(tpl) {
  if (!tpl.updatedAt) return '—'
  const by = tpl.updatedByName ? `${tpl.updatedByName} · ` : ''
  return `${by}${formatTime(tpl.updatedAt)}`
}

async function submitSave() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  const maxItems = Number(form.maxItems)
  if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 30) {
    ElMessage.error('评分项上限须为 1-30 的整数')
    return
  }
  for (const step of steps.value) {
    const timeout = Number(step.timeoutSeconds)
    if (!Number.isInteger(timeout) || timeout < 5 || timeout > 1800) {
      ElMessage.error(`「${step.label}」单步超时须为 5-1800 的整数`)
      return
    }
  }
  const payload = {
    templateId: isBuiltIn.value ? null : detail.value.templateId,
    name: form.name.trim(),
    description: form.description.trim(),
    maxItems,
    steps: steps.value.map((step) => ({
      agentProfile: step.agentProfile,
      enabled: step.required ? true : Boolean(step.enabled),
      timeoutSeconds: Number(step.timeoutSeconds),
    })),
  }
  saving.value = true
  try {
    const saved = await saveFlowTemplate(payload)
    ElMessage.success(isBuiltIn.value ? '已保存为新的自定义模板' : '已保存模板修改')
    await loadList(saved.templateId)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  if (!session.user) {
    try {
      await loadUser()
    } catch {
      // 路由守卫会处理未登录跳转
    }
  }
  userReady.value = true
  if (admin.value) {
    await loadList(typeof route.query.templateId === 'string' ? route.query.templateId : undefined)
  }
})
</script>

<template>
  <div v-if="!userReady" v-loading="true" class="page-card placeholder" />
  <el-result
    v-else-if="!admin"
    icon="warning"
    title="无权访问"
    sub-title="流程模板仅管理员可维护。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="template-page">
    <div class="page-card">
      <div class="page-head">
        <h2>流程模板</h2>
        <p class="sub">
          固定五阶段骨架：可启停数字员工、设置单步超时与评分项上限；人工确认评分表关卡锁定不可关闭。模板按租户保存，内置模板不可直接修改，可另存为自定义模板。
        </p>
      </div>

      <div class="toolbar">
        <el-select
          v-model="selectedId"
          placeholder="切换模板"
          style="width: 280px"
          :disabled="loading || !templates.length"
          @change="selectTemplate"
        >
          <el-option
            v-for="tpl in templates"
            :key="tpl.templateId"
            :label="`${tpl.name}${tpl.builtIn ? '（内置）' : ''}`"
            :value="tpl.templateId"
          />
        </el-select>
        <el-tag size="small" :type="isBuiltIn ? 'info' : 'success'">
          {{ isBuiltIn ? '内置默认' : '自定义模板' }}
        </el-tag>
        <span v-if="detail" class="template-meta">
          模板 ID：<span class="mono">{{ detail.templateId }}</span>
          <template v-if="!isBuiltIn && (detail.updatedByName || detail.updatedAt)">
            · 最近更新：{{ detail.updatedByName || '—' }} {{ formatTime(detail.updatedAt) }}
          </template>
        </span>
        <div class="spacer" />
        <el-button :loading="loading || detailLoading" @click="loadList(selectedId)">刷新</el-button>
      </div>
    </div>

    <div v-loading="detailLoading" class="page-card">
      <el-empty v-if="!detail" description="暂无流程模板" />
      <el-form
        v-else
        ref="formRef"
        :model="form"
        :rules="formRules"
        label-position="top"
        @submit.prevent
      >
        <div class="form-grid">
          <el-form-item label="模板名称" prop="name">
            <el-input v-model="form.name" maxlength="120" />
          </el-form-item>
          <el-form-item label="模板说明" prop="description">
            <el-input v-model="form.description" maxlength="500" />
          </el-form-item>
          <el-form-item label="评分项上限">
            <el-input-number v-model="form.maxItems" :min="1" :max="30" controls-position="right" />
            <span class="unit-hint">评分项数量上限，1-30</span>
          </el-form-item>
        </div>

        <div class="flow-canvas">
          <template v-for="(group, index) in stageGroups" :key="group.key">
            <div v-if="index > 0" class="flow-arrow" aria-hidden="true">→</div>
            <div class="flow-stage" :data-stage="group.key">
              <div class="flow-stage-h">
                <span class="flow-stage-no">{{ index + 1 }}</span>
                <b>{{ group.label }}</b>
              </div>
              <div
                v-for="step in group.steps"
                :key="step.agentProfile"
                class="flow-emp"
                :class="{ disabled: !step.required && !step.enabled }"
              >
                <div class="flow-emp-head">
                  <el-tag v-if="step.required" size="small" type="primary" effect="dark">必选</el-tag>
                  <el-checkbox
                    v-else
                    v-model="step.enabled"
                    :label="step.label"
                  />
                  <b v-if="step.required">{{ step.label }}</b>
                  <span v-if="step.required" class="flow-emp-code mono">
                    {{ step.agentProfile }}
                  </span>
                </div>
                <div class="flow-emp-meta">
                  <span>单步超时</span>
                  <el-input-number
                    v-model="step.timeoutSeconds"
                    :min="step.timeoutMin"
                    :max="step.timeoutMax"
                    :step="10"
                    size="small"
                    controls-position="right"
                  />
                  <span>秒</span>
                  <el-tag v-if="step.required" size="small" type="primary">核心必选</el-tag>
                </div>
                <div class="flow-emp-fb">{{ step.fallback }}</div>
              </div>

              <div v-if="group.key === 'tender'" class="flow-gate locked">
                <b>
                  <el-tag size="small" type="info">锁定</el-tag>
                  {{ humanGate?.label || '人工确认评分表' }}
                </b>
                <span>状态：{{ humanGate?.status || 'AWAITING_RUBRIC' }} · 合规关卡不可关闭</span>
                <div v-if="humanGate?.note" class="flow-emp-fb">{{ humanGate.note }}</div>
              </div>

              <div v-if="group.key === 'report'" class="flow-local">
                <b>评标报告汇总</b>
                <div class="flow-emp-fb">本地聚合评分与待复核项，不调用数字员工</div>
              </div>
            </div>
          </template>
        </div>

        <div class="flow-actions">
          <el-button type="primary" :loading="saving" @click="submitSave">
            {{ isBuiltIn ? '保存为自定义模板' : '保存模板修改' }}
          </el-button>
          <span class="action-hint">
            {{
              isBuiltIn
                ? '内置默认模板不可直接修改；保存后生成新的自定义模板。'
                : '修改仅影响之后用该模板新建的流程，已创建流程使用创建时快照。'
            }}
          </span>
        </div>
        <p class="foot-hint">
          停用数字员工时流程引擎使用本地兜底或转人工复核，核心员工“评分项逐项判分”不可停用。
        </p>
      </el-form>
    </div>

    <div v-loading="loading" class="page-card">
      <div class="list-head">
        <h3>模板清单</h3>
        <span class="sub-line">
          共 {{ templates.length }} 个（内置模板固定置顶，自定义模板按更新时间倒序）
        </span>
      </div>
      <el-table :data="templates" row-key="templateId">
        <el-table-column label="模板" min-width="220">
          <template #default="{ row }">
            <b>{{ row.name }}</b>
            <div class="sub-line mono">{{ row.templateId }}</div>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.builtIn ? 'info' : 'success'">
              {{ row.builtIn ? '内置默认' : '自定义' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="评分项上限" width="110">
          <template #default="{ row }">{{ row.maxItems }}</template>
        </el-table-column>
        <el-table-column label="启用员工" width="110">
          <template #default="{ row }">{{ enabledCount(row) }}</template>
        </el-table-column>
        <el-table-column label="最近更新" min-width="190">
          <template #default="{ row }">{{ updatedText(row) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="row.templateId === selectedId"
              @click="selectTemplate(row.templateId)"
            >
              {{ row.templateId === selectedId ? '当前查看' : row.builtIn ? '查看 / 另存' : '编辑' }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty description="暂无流程模板" />
        </template>
      </el-table>
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.template-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.template-page .page-card {
  margin: 0;
}

.template-meta {
  color: var(--ink3);
  font-size: 12px;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  column-gap: 16px;
}

.unit-hint {
  margin-left: 10px;
  color: var(--ink3);
  font-size: 12px;
}

.flow-canvas {
  display: flex;
  align-items: stretch;
  gap: 6px;
  margin-top: 8px;
  padding: 12px;
  background: #f8f9fb;
  border: 1px solid #e8ebf0;
  border-radius: 12px;
  overflow-x: auto;
}

.flow-arrow {
  display: flex;
  align-items: center;
  color: #b0b6c0;
  font-size: 14px;
  flex: 0 0 12px;
  justify-content: center;
}

.flow-stage {
  flex: 1 1 190px;
  min-width: 190px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: #fff;
  border: 1px solid #e2e7f0;
  border-radius: 10px;
}

.flow-stage-h {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
}

.flow-stage-no {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #0f1115;
  color: #fff;
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.flow-emp {
  padding: 9px 10px;
  border: 1px solid #e8ebf0;
  border-radius: 8px;
  background: #fbfcfd;
  line-height: 1.4;
}

.flow-emp.disabled {
  opacity: 0.55;
}

.flow-emp-head {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 4px 6px;
  font-size: 13px;
  margin-bottom: 6px;
}

.flow-emp-head :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
}

.flow-emp-head :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.35;
}

.flow-emp-code {
  color: var(--ink3);
  font-size: 11px;
  width: 100%;
  margin-top: -2px;
}

.flow-emp-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  font-size: 12px;
  color: #61666b;
}

.flow-emp-meta :deep(.el-input-number) {
  width: 84px;
}

.flow-emp-fb {
  margin-top: 6px;
  color: var(--ink3);
  font-size: 11.5px;
  line-height: 1.5;
}

.flow-gate {
  padding: 9px 10px;
  border: 1px dashed #cfd5df;
  border-radius: 8px;
  background: #f4f5f7;
  font-size: 12px;
  color: #4b5057;
  line-height: 1.6;
}

.flow-gate b {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 6px;
}

.flow-local {
  padding: 9px 10px;
  border: 1px dashed #cfd5df;
  border-radius: 8px;
  background: #f4f5f7;
  font-size: 12px;
  color: #4b5057;
}

.flow-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
}

.action-hint {
  color: var(--ink3);
  font-size: 12px;
}

.foot-hint {
  margin: 10px 0 0;
  color: var(--ink3);
  font-size: 12px;
}

.list-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 12px;
}

.list-head h3 {
  margin: 0;
  font-size: 15px;
}

.sub-line {
  color: var(--ink3);
  font-size: 12px;
  line-height: 1.5;
}

@media (max-width: 900px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
