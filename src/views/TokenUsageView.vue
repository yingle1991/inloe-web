<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  getTokenUsageOverview,
  getTokenUsagePrices,
  getTokenUsageRecords,
  isAdmin,
  saveTokenUsagePrices,
} from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const SOURCE_OPTIONS = [
  { value: '', label: '全部来源' },
  { value: 'dsh_web', label: 'DSH 网页会话' },
  { value: 'auto_memory', label: '自动记忆汇总' },
  { value: 'gateway_task', label: '网关任务' },
  { value: 'backend_job', label: '后台模型调用' },
  { value: 'model_test', label: '模型连接测试（不计费）' },
]

const GROUP_OPTIONS = [
  { value: 'day', label: '按天趋势' },
  { value: 'model', label: '按模型' },
  { value: 'provider', label: '按服务商' },
  { value: 'user', label: '按用户' },
  { value: 'org', label: '按组织' },
  { value: 'source', label: '按来源' },
]

function dateText(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const defaultTo = new Date()
const defaultFrom = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)

const filters = reactive({
  range: [dateText(defaultFrom), dateText(defaultTo)],
  source: '',
  providerId: '',
  model: '',
  userId: '',
  orgId: '',
})
const groupBy = ref('day')
const activeTab = ref('overview')

const overviewLoading = ref(false)
const overview = reactive({
  from: '',
  to: '',
  currency: 'CNY',
  summary: {},
  groups: [],
})

const recordsLoading = ref(false)
const records = reactive({ items: [], total: 0 })
const page = ref(1)
const size = ref(20)

const pricesLoading = ref(false)
const prices = ref([])

const priceDialogVisible = ref(false)
const priceSaving = ref(false)
const priceEditing = ref(null)
const priceForm = reactive({
  providerId: '',
  modelName: '',
  inputPricePerMillion: 0,
  outputPricePerMillion: 0,
  cacheReadPricePerMillion: 0,
  cacheWritePricePerMillion: 0,
})

function numberOrZero(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function formatInt(value) {
  return numberOrZero(value).toLocaleString('zh-CN')
}

function formatTokens(value) {
  const n = numberOrZero(value)
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}

function formatCost(value) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `¥${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`
}

function sourceLabel(value) {
  return SOURCE_OPTIONS.find((item) => item.value === value)?.label || value || '—'
}

function groupTitle(value) {
  return GROUP_OPTIONS.find((item) => item.value === value)?.label || '分组'
}

const summary = computed(() => overview.summary || {})
const groupMaxTokens = computed(() => {
  const max = Math.max(...(overview.groups || []).map((group) => numberOrZero(group.totalTokens)), 0)
  return max > 0 ? max : 1
})

function buildQuery(extra = {}) {
  const [from, to] = filters.range || []
  return {
    from: from || undefined,
    to: to || undefined,
    source: filters.source || undefined,
    providerId: filters.providerId.trim() || undefined,
    model: filters.model.trim() || undefined,
    userId: filters.userId.trim() || undefined,
    orgId: filters.orgId.trim() || undefined,
    ...extra,
  }
}

async function loadOverview() {
  overviewLoading.value = true
  try {
    const data = await getTokenUsageOverview(buildQuery({ groupBy: groupBy.value }))
    overview.from = data.from || ''
    overview.to = data.to || ''
    overview.currency = data.currency || 'CNY'
    overview.summary = data.summary || {}
    overview.groups = data.groups || []
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    overviewLoading.value = false
  }
}

async function loadRecords() {
  recordsLoading.value = true
  try {
    const data = await getTokenUsageRecords(buildQuery({ page: page.value, size: size.value }))
    records.items = data.items || []
    records.total = data.total || 0
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    recordsLoading.value = false
  }
}

async function loadPrices() {
  pricesLoading.value = true
  try {
    const data = await getTokenUsagePrices()
    prices.value = data.items || []
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    pricesLoading.value = false
  }
}

function search() {
  page.value = 1
  if (activeTab.value === 'overview') loadOverview()
  else if (activeTab.value === 'records') loadRecords()
  else loadPrices()
}

function resetFilters() {
  filters.range = [dateText(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)), dateText(new Date())]
  filters.source = ''
  filters.providerId = ''
  filters.model = ''
  filters.userId = ''
  filters.orgId = ''
  search()
}

function handleTabChange(name) {
  if (name === 'overview') loadOverview()
  else if (name === 'records') loadRecords()
  else loadPrices()
}

function handleGroupChange() {
  loadOverview()
}

function handlePageChange(next) {
  page.value = next
  loadRecords()
}

function handleSizeChange(next) {
  size.value = next
  page.value = 1
  loadRecords()
}

function openEditPrice(row) {
  priceEditing.value = row
  Object.assign(priceForm, {
    providerId: row.providerId,
    modelName: row.modelName,
    inputPricePerMillion: numberOrZero(row.inputPricePerMillion),
    outputPricePerMillion: numberOrZero(row.outputPricePerMillion),
    cacheReadPricePerMillion: numberOrZero(row.cacheReadPricePerMillion),
    cacheWritePricePerMillion: numberOrZero(row.cacheWritePricePerMillion),
  })
  priceDialogVisible.value = true
}

function openCreatePrice() {
  priceEditing.value = null
  Object.assign(priceForm, {
    providerId: '',
    modelName: '',
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    cacheReadPricePerMillion: 0,
    cacheWritePricePerMillion: 0,
  })
  priceDialogVisible.value = true
}

async function submitPrice() {
  const providerId = priceForm.providerId.trim()
  const modelName = priceForm.modelName.trim()
  if (!providerId || !modelName) {
    ElMessage.warning('请填写服务商标识与模型名称')
    return
  }
  const values = [
    priceForm.inputPricePerMillion,
    priceForm.outputPricePerMillion,
    priceForm.cacheReadPricePerMillion,
    priceForm.cacheWritePricePerMillion,
  ].map(Number)
  if (values.some((v) => !Number.isFinite(v) || v < 0)) {
    ElMessage.warning('单价必须为不小于 0 的数字')
    return
  }
  priceSaving.value = true
  try {
    await saveTokenUsagePrices([
      {
        providerId,
        modelName,
        inputPricePerMillion: values[0],
        outputPricePerMillion: values[1],
        cacheReadPricePerMillion: values[2],
        cacheWritePricePerMillion: values[3],
        currency: 'CNY',
      },
    ])
    ElMessage.success(`已保存 ${providerId} / ${modelName} 的单价`)
    priceDialogVisible.value = false
    await loadPrices()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    priceSaving.value = false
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
  if (admin.value) await loadOverview()
})
</script>

<template>
  <div v-if="!userReady" v-loading="true" class="page-card placeholder" />
  <el-result
    v-else-if="!admin"
    icon="warning"
    title="无权访问"
    sub-title="Token 用量统计仅管理员可查看或维护。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="usage-page">
    <div class="page-card">
      <div class="page-head">
        <h2>用量统计</h2>
        <p class="sub">
          汇总 DSH 网页会话、自动记忆汇总、网关任务与后台模型调用的 token 消耗；按模型单价估算费用，
          未配置单价的调用会单独提示，模型连接测试只统计不计费。
        </p>
      </div>

      <div class="filter-bar">
        <div class="filter-item">
          <span class="filter-label">日期</span>
          <el-date-picker
            v-model="filters.range"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            style="width: 250px"
          />
        </div>
        <div class="filter-item">
          <span class="filter-label">来源</span>
          <el-select v-model="filters.source" style="width: 170px">
            <el-option
              v-for="item in SOURCE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">服务商</span>
          <el-input v-model="filters.providerId" placeholder="providerId" clearable style="width: 150px" />
        </div>
        <div class="filter-item">
          <span class="filter-label">模型</span>
          <el-input v-model="filters.model" placeholder="模型名称" clearable style="width: 160px" />
        </div>
        <div class="filter-item">
          <span class="filter-label">用户</span>
          <el-input v-model="filters.userId" placeholder="用户 ID" clearable style="width: 140px" />
        </div>
        <div class="filter-actions">
          <el-button @click="resetFilters">重置</el-button>
          <el-button type="primary" :loading="overviewLoading || recordsLoading" @click="search">
            查询
          </el-button>
        </div>
      </div>
    </div>

    <div class="page-card">
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="总览" name="overview">
          <div v-loading="overviewLoading" class="overview-pane">
            <div class="summary-grid">
              <div class="summary-card">
                <span class="summary-label">调用次数</span>
                <b class="summary-value">{{ formatInt(summary.calls) }}</b>
                <span class="summary-sub">计费调用 {{ formatInt(summary.billableCalls) }} 次</span>
              </div>
              <div class="summary-card">
                <span class="summary-label">总 Token</span>
                <b class="summary-value">{{ formatTokens(summary.totalTokens) }}</b>
                <span class="summary-sub">明细 {{ formatInt(summary.totalTokens) }}</span>
              </div>
              <div class="summary-card">
                <span class="summary-label">输入 / 输出</span>
                <b class="summary-value small">
                  {{ formatTokens(summary.inputTokens) }} / {{ formatTokens(summary.outputTokens) }}
                </b>
                <span class="summary-sub">
                  缓存读 {{ formatTokens(summary.cacheReadTokens) }} · 写 {{ formatTokens(summary.cacheWriteTokens) }}
                </span>
              </div>
              <div class="summary-card">
                <span class="summary-label">思考 Token</span>
                <b class="summary-value">{{ formatTokens(summary.reasoningTokens) }}</b>
                <span class="summary-sub">仅统计，不重复计价</span>
              </div>
              <div class="summary-card accent">
                <span class="summary-label">估算费用</span>
                <b class="summary-value">{{ formatCost(summary.estimatedCost) }}</b>
                <span class="summary-sub">
                  <template v-if="numberOrZero(summary.unpricedCalls) > 0">
                    {{ formatInt(summary.unpricedCalls) }} 次调用未配置单价
                  </template>
                  <template v-else>全部计费调用均已定价</template>
                </span>
              </div>
            </div>

            <div class="group-head">
              <h3>{{ groupTitle(groupBy) }}</h3>
              <el-radio-group v-model="groupBy" size="small" @change="handleGroupChange">
                <el-radio-button v-for="item in GROUP_OPTIONS" :key="item.value" :value="item.value">
                  {{ item.label }}
                </el-radio-button>
              </el-radio-group>
            </div>

            <div v-if="overview.groups.length" class="bars">
              <div v-for="group in overview.groups" :key="group.key" class="bar-row">
                <div class="bar-label">
                  <b>{{ group.label || group.key || '未知' }}</b>
                  <span class="sub-line">{{ formatInt(group.calls) }} 次 · {{ formatCost(group.estimatedCost) }}</span>
                </div>
                <div class="bar-track">
                  <div
                    class="bar-fill"
                    :style="{ width: `${Math.max(2, (numberOrZero(group.totalTokens) / groupMaxTokens) * 100)}%` }"
                  />
                </div>
                <div class="bar-value">
                  <span class="mono">{{ formatTokens(group.totalTokens) }}</span>
                  <span class="sub-line">
                    入 {{ formatTokens(group.inputTokens) }} · 出 {{ formatTokens(group.outputTokens) }}
                  </span>
                </div>
              </div>
            </div>
            <el-empty v-else description="所选时间与筛选条件下暂无用量记录" />
          </div>
        </el-tab-pane>

        <el-tab-pane label="调用明细" name="records">
          <div class="toolbar">
            <span class="sub-line">共 {{ formatInt(records.total) }} 条用量记录</span>
            <div class="spacer" />
            <el-button :loading="recordsLoading" @click="loadRecords">刷新</el-button>
          </div>
          <el-table v-loading="recordsLoading" :data="records.items" row-key="usageId">
            <el-table-column label="时间" width="150">
              <template #default="{ row }">{{ formatTime(row.occurredAt) }}</template>
            </el-table-column>
            <el-table-column label="来源" width="135">
              <template #default="{ row }">
                <el-tag size="small" :type="row.billable ? 'info' : 'warning'" effect="plain">
                  {{ sourceLabel(row.source) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="用户 / 组织" min-width="120">
              <template #default="{ row }">
                <div>{{ row.username || row.userId || '—' }}</div>
                <div class="sub-line mono">{{ row.orgId || '—' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="任务 / 会话" min-width="165">
              <template #default="{ row }">
                <div class="mono ellipsis">{{ row.taskId || '—' }}</div>
                <div class="sub-line mono ellipsis">{{ row.sessionId || row.agentProfile || '—' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="服务商 / 模型" min-width="155">
              <template #default="{ row }">
                <div class="mono">{{ row.providerId || '—' }}</div>
                <div class="sub-line mono">{{ row.modelName || '—' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="输入 / 输出" width="125">
              <template #default="{ row }">
                <div>{{ formatInt(row.inputTokens) }} / {{ formatInt(row.outputTokens) }}</div>
                <div class="sub-line">缓存 {{ formatInt(row.cacheReadTokens) + formatInt(row.cacheWriteTokens) }}</div>
              </template>
            </el-table-column>
            <el-table-column label="总 Token" width="95" align="right">
              <template #default="{ row }">
                <span class="mono">{{ formatInt(row.totalTokens) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="估算费用" width="105" align="right">
              <template #default="{ row }">
                <span v-if="!row.billable" class="sub-line">不计费</span>
                <span v-else-if="row.priced" class="mono">{{ formatCost(row.estimatedCost) }}</span>
                <el-tag v-else size="small" type="warning" effect="plain">未定价</el-tag>
              </template>
            </el-table-column>
          </el-table>
          <div class="pager">
            <el-pagination
              :current-page="page"
              :page-size="size"
              :page-sizes="[20, 50, 100]"
              :total="records.total"
              layout="total, sizes, prev, pager, next"
              @current-change="handlePageChange"
              @size-change="handleSizeChange"
            />
          </div>
        </el-tab-pane>

        <el-tab-pane label="模型单价" name="prices">
          <div class="toolbar">
            <span class="sub-line">单价单位：元 / 百万 token；新单价仅对之后入账的调用生效，不回溯修改历史费用。</span>
            <div class="spacer" />
            <el-button :loading="pricesLoading" @click="loadPrices">刷新</el-button>
            <el-button type="primary" @click="openCreatePrice">新增单价</el-button>
          </div>
          <el-table v-loading="pricesLoading" :data="prices" :row-key="(row) => `${row.providerId}|${row.modelName}`">
            <el-table-column label="服务商" min-width="160">
              <template #default="{ row }">
                <b>{{ row.providerDisplayName || row.providerId }}</b>
                <div class="sub-line mono">{{ row.providerId }}</div>
              </template>
            </el-table-column>
            <el-table-column label="模型" min-width="180">
              <template #default="{ row }">
                <span class="mono">{{ row.modelName }}</span>
              </template>
            </el-table-column>
            <el-table-column label="输入" width="96" align="right">
              <template #default="{ row }">{{ numberOrZero(row.inputPricePerMillion) }}</template>
            </el-table-column>
            <el-table-column label="输出" width="96" align="right">
              <template #default="{ row }">{{ numberOrZero(row.outputPricePerMillion) }}</template>
            </el-table-column>
            <el-table-column label="缓存读" width="96" align="right">
              <template #default="{ row }">{{ numberOrZero(row.cacheReadPricePerMillion) }}</template>
            </el-table-column>
            <el-table-column label="缓存写" width="96" align="right">
              <template #default="{ row }">{{ numberOrZero(row.cacheWritePricePerMillion) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="96">
              <template #default="{ row }">
                <el-tag v-if="row.configured" size="small" type="success">已定价</el-tag>
                <el-tag v-else size="small" type="warning" effect="plain">未定价</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="更新时间" width="160">
              <template #default="{ row }">
                <span class="sub-line">{{ row.updatedAt ? formatTime(row.updatedAt) : '—' }}</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openEditPrice(row)">设置单价</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog
      v-model="priceDialogVisible"
      :title="priceEditing ? '设置模型单价' : '新增模型单价'"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="150px">
        <el-form-item label="服务商标识">
          <el-input v-model="priceForm.providerId" :disabled="Boolean(priceEditing)" placeholder="如 a100" />
        </el-form-item>
        <el-form-item label="模型名称">
          <el-input v-model="priceForm.modelName" :disabled="Boolean(priceEditing)" placeholder="如 deepseek-v4" />
        </el-form-item>
        <el-form-item label="输入单价（元/M）">
          <el-input-number v-model="priceForm.inputPricePerMillion" :min="0" :precision="6" :step="0.1" controls-position="right" class="price-input" />
        </el-form-item>
        <el-form-item label="输出单价（元/M）">
          <el-input-number v-model="priceForm.outputPricePerMillion" :min="0" :precision="6" :step="0.1" controls-position="right" class="price-input" />
        </el-form-item>
        <el-form-item label="缓存读单价（元/M）">
          <el-input-number v-model="priceForm.cacheReadPricePerMillion" :min="0" :precision="6" :step="0.01" controls-position="right" class="price-input" />
        </el-form-item>
        <el-form-item label="缓存写单价（元/M）">
          <el-input-number v-model="priceForm.cacheWritePricePerMillion" :min="0" :precision="6" :step="0.01" controls-position="right" class="price-input" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="priceDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="priceSaving" @click="submitPrice">保存单价</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.usage-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.usage-page .page-card {
  margin: 0;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
}

.filter-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.filter-label {
  color: var(--ink3);
  font-size: 13px;
  white-space: nowrap;
}

.filter-actions {
  display: inline-flex;
  gap: 8px;
  margin-left: auto;
}

.overview-pane {
  min-height: 240px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.summary-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border: 1px solid #eef0f3;
  border-radius: 10px;
  background: #fafbfc;
}

.summary-card.accent {
  background: #f4f8ff;
  border-color: #dbe8ff;
}

.summary-label {
  color: var(--ink3);
  font-size: 12px;
}

.summary-value {
  font-size: 24px;
  line-height: 1.25;
  color: #0f1115;
}

.summary-value.small {
  font-size: 19px;
}

.summary-sub {
  color: var(--ink3);
  font-size: 12px;
}

.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin: 22px 0 12px;
}

.group-head h3 {
  margin: 0;
  font-size: 15px;
}

.bars {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bar-row {
  display: grid;
  grid-template-columns: 190px 1fr 190px;
  align-items: center;
  gap: 12px;
}

.bar-label {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.bar-label b {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bar-track {
  height: 10px;
  background: #eef1f5;
  border-radius: 999px;
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #4c7df0, #7aa4ff);
  transition: width 0.25s ease;
}

.bar-value {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.45;
}

.sub-line {
  color: var(--ink3);
  font-size: 12px;
}

.ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.price-input {
  width: 180px;
}

@media (max-width: 860px) {
  .bar-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .bar-value {
    align-items: flex-start;
  }
}
</style>
