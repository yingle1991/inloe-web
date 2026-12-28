<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  getMostNotice,
  getMostNoticeStats,
  isAdmin,
  listMostNotices,
  listMostNoticeRuns,
  startMostNoticeCrawl,
  updateMostNoticeSchedule,
} from '../api'
import { loadUser, state as session } from '../store'

const admin = computed(() => isAdmin(session.user))
const running = computed(() => !!stats.value.running)

const loading = ref(false)
const statsLoading = ref(false)
const runsLoading = ref(false)
const crawlingMode = ref(null)

const rows = ref([])
const total = ref(0)
const runs = ref([])
const keyword = ref('')
const source = ref('')
const dateRange = ref([])
const query = reactive({ page: 1, size: 20 })

function emptyStats() {
  return {
    total: 0,
    externalCount: 0,
    earliestPublishDate: null,
    latestPublishDate: null,
    lastCrawledAt: null,
    running: false,
    runningRunId: null,
    schedule: null,
    lastRun: null,
    lastSuccess: null,
  }
}

const stats = ref(emptyStats())
const schedule = computed(() => stats.value.schedule || null)
const lastRun = computed(() => stats.value.lastRun || null)
const lastSuccess = computed(() => stats.value.lastSuccess || null)

function dash(value) {
  return value === null || value === undefined || value === '' ? '—' : value
}

function filters() {
  return {
    keyword: keyword.value.trim() || undefined,
    source: source.value.trim() || undefined,
    dateFrom: dateRange.value?.[0] || undefined,
    dateTo: dateRange.value?.[1] || undefined,
  }
}

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    const data = await listMostNotices({ page: query.page, size: query.size, ...filters() })
    rows.value = data.items || []
    total.value = data.total || 0
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) loading.value = false
  }
}

let wasRunning = false

async function loadStats(silent = false) {
  if (!silent) statsLoading.value = true
  try {
    const data = await getMostNoticeStats()
    stats.value = { ...emptyStats(), ...(data || {}) }
    if (stats.value.running) {
      wasRunning = true
      startPolling()
    } else {
      stopPolling()
    }
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) statsLoading.value = false
  }
}

async function loadRuns(silent = false) {
  if (!silent) runsLoading.value = true
  try {
    const data = await listMostNoticeRuns({ limit: 10 })
    runs.value = data.items || []
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) runsLoading.value = false
  }
}

let pollTimer = null
let polling = false

function startPolling() {
  if (pollTimer) return
  pollTimer = setInterval(pollWhileRunning, 3000)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function pollWhileRunning() {
  if (polling) return
  polling = true
  try {
    const data = await getMostNoticeStats()
    stats.value = { ...emptyStats(), ...(data || {}) }
    await loadRuns(true)
    if (!stats.value.running) {
      stopPolling()
      await load(true)
      if (wasRunning) ElMessage.success('通知公告爬取已完成，列表已刷新')
      wasRunning = false
    }
  } catch {
    // 轮询失败静默，等待下一次重试
  } finally {
    polling = false
  }
}

async function refreshAll() {
  await Promise.all([load(), loadStats(), loadRuns()])
}

function search() {
  query.page = 1
  load()
}

function reset() {
  keyword.value = ''
  source.value = ''
  dateRange.value = []
  query.page = 1
  load()
}

async function confirmCrawl(mode) {
  if (running.value) {
    ElMessage.warning('已有爬取任务正在运行，请等待完成')
    return
  }
  if (mode === 'full') {
    try {
      await ElMessageBox.confirm(
        '全量爬取会重新抓取列表与全部公告详情，预计耗时数分钟；期间其他爬取会被拒绝。确定继续？',
        '全量爬取确认',
        { type: 'warning', confirmButtonText: '开始全量爬取', cancelButtonText: '取消' },
      )
    } catch {
      return
    }
  }
  await startCrawl(mode)
}

async function startCrawl(mode) {
  crawlingMode.value = mode
  try {
    const res = await startMostNoticeCrawl({ mode })
    ElMessage.success(`已开始${mode === 'full' ? '全量' : '增量'}爬取（任务 #${res.runId}）`)
    stats.value = { ...stats.value, running: true, runningRunId: res.runId }
    wasRunning = true
    startPolling()
    await loadRuns(true)
  } catch (error) {
    if (error.code === 'MOST_NOTICE_CRAWL_RUNNING') {
      ElMessage.warning(error.message)
      wasRunning = true
      await loadStats(true)
    } else {
      ElMessage.error(error.message)
    }
  } finally {
    crawlingMode.value = null
  }
}

// ---------- 定时配置 ----------

const scheduleDialog = ref(false)
const scheduleSaving = ref(false)
const scheduleForm = reactive({ enabled: true, cron: '0 0 8 * * *' })
const cronPresets = [
  { label: '每天 08:00', expr: '0 0 8 * * *' },
  { label: '每天 00:00', expr: '0 0 0 * * *' },
  { label: '每 6 小时', expr: '0 0 */6 * * *' },
  { label: '每周一 08:00', expr: '0 0 8 * * MON' },
  { label: '每月 1 日 08:00', expr: '0 0 8 1 * *' },
]

function openSchedule() {
  const current = stats.value.schedule
  scheduleForm.enabled = current ? !!current.enabled : true
  scheduleForm.cron = current?.cron || '0 0 8 * * *'
  scheduleDialog.value = true
}

async function saveSchedule() {
  const cron = scheduleForm.cron.trim().replace(/\s+/g, ' ')
  if (scheduleForm.enabled && !cron) {
    ElMessage.warning('请填写 Cron 表达式')
    return
  }
  scheduleSaving.value = true
  try {
    const saved = await updateMostNoticeSchedule({ enabled: scheduleForm.enabled, cron })
    stats.value = { ...stats.value, schedule: saved }
    scheduleDialog.value = false
    ElMessage.success(
      saved.enabled
        ? `定时爬取已保存，下次执行：${saved.nextRunAt || '待计算'}`
        : '已停用定时爬取',
    )
    await loadStats(true)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    scheduleSaving.value = false
  }
}

// ---------- 公告详情 ----------

const drawerVisible = ref(false)
const detailLoading = ref(false)
const detail = ref(null)

async function openDetail(row) {
  drawerVisible.value = true
  detailLoading.value = true
  detail.value = null
  try {
    detail.value = await getMostNotice(row.id)
  } catch (error) {
    ElMessage.error(error.message)
    drawerVisible.value = false
  } finally {
    detailLoading.value = false
  }
}

// ---------- 执行记录展示 ----------

function runTriggerLabel(value) {
  return { MANUAL: '手工', SCHEDULE: '定时' }[value] || value || '—'
}

function runModeLabel(value) {
  return { INCREMENTAL: '增量', FULL: '全量' }[value] || value || '—'
}

function runStatusLabel(value) {
  return { RUNNING: '运行中', SUCCEEDED: '成功', FAILED: '失败' }[value] || value || '—'
}

function runStatusType(value) {
  return { RUNNING: 'warning', SUCCEEDED: 'success', FAILED: 'danger' }[value] || 'info'
}

function runStats(run) {
  if (!run) return '—'
  if (run.status === 'RUNNING') return '抓取进行中…'
  const parts = [
    `${run.pagesTotal} 页`,
    `列表 ${run.listTotal} 条`,
    `新增 ${run.inserted}`,
    `更新 ${run.updated}`,
  ]
  if (run.external) parts.push(`外链 ${run.external}`)
  if (run.detailFailed) parts.push(`详情失败 ${run.detailFailed}`)
  return parts.join(' / ')
}

onMounted(async () => {
  if (!session.user) {
    try {
      await loadUser()
    } catch {
      // 路由守卫会处理未登录跳转
    }
  }
  await Promise.all([load(), loadStats(), loadRuns()])
})

onBeforeUnmount(stopPolling)
</script>

<template>
  <div class="page-card">
    <div class="page-head">
      <div class="head-row">
        <div>
          <h2>通知公告</h2>
          <p class="sub">
            定时抓取国家科技管理信息系统公共服务平台（科技部）通知公告并保存到数据表
            <span class="mono">inloe_most_notice</span>，供「科技部通知公告助手」数字员工只读检索。
            <template v-if="!admin">当前账号为只读权限，定时配置与手动爬取由管理员操作。</template>
          </p>
        </div>
        <el-tag v-if="!admin" size="small" type="info" effect="plain">只读</el-tag>
        <el-tag v-else-if="running" size="small" type="warning" effect="light">
          爬取中 #{{ stats.runningRunId }} · 每 3 秒自动刷新
        </el-tag>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-label">公告总数</div>
        <div class="stat-value">{{ stats.total }}</div>
        <div class="stat-sub">外链 {{ stats.externalCount }} 条（仅元信息）</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">最新发布日期</div>
        <div class="stat-value small">{{ dash(stats.latestPublishDate) }}</div>
        <div class="stat-sub">最早 {{ dash(stats.earliestPublishDate) }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">最近抓取</div>
        <div class="stat-value small">{{ dash(stats.lastCrawledAt) }}</div>
        <div class="stat-sub">{{ lastSuccess ? `最近成功 #${lastSuccess.id}` : '尚无成功记录' }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">定时爬取</div>
        <div class="stat-value small">
          {{ schedule ? (schedule.enabled ? schedule.cron : '未启用') : '未配置' }}
        </div>
        <div class="stat-sub">
          {{ schedule?.enabled ? `下次 ${dash(schedule.nextRunAt)}` : '管理员可在“定时配置”中启用' }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">运行状态</div>
        <div class="stat-value small">
          <span class="status-dot" :class="{ running }" />
          {{ running ? `爬取中 #${stats.runningRunId}` : '空闲' }}
        </div>
        <div class="stat-sub">
          {{ lastRun ? `上次 #${lastRun.id} ${runStatusLabel(lastRun.status)}` : '暂无执行记录' }}
        </div>
      </div>
    </div>

    <div class="toolbar">
      <el-input
        v-model="keyword"
        clearable
        placeholder="关键词（标题/来源/正文）"
        style="width: 220px"
        @keyup.enter="search"
      />
      <el-input
        v-model="source"
        clearable
        placeholder="来源单位，如 科技部"
        style="width: 170px"
        @keyup.enter="search"
      />
      <el-date-picker
        v-model="dateRange"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="开始日期"
        end-placeholder="结束日期"
        range-separator="至"
        style="width: 260px"
        @change="search"
      />
      <el-button type="primary" :loading="loading" @click="search">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <div class="spacer" />
      <el-button :loading="statsLoading" @click="refreshAll">刷新</el-button>
      <template v-if="admin">
        <el-button @click="openSchedule">定时配置</el-button>
        <el-button
          type="primary"
          :disabled="running || !!crawlingMode"
          :loading="crawlingMode === 'incremental'"
          @click="startCrawl('incremental')"
        >
          立即增量爬取
        </el-button>
        <el-button
          :disabled="running || !!crawlingMode"
          :loading="crawlingMode === 'full'"
          @click="confirmCrawl('full')"
        >
          全量爬取
        </el-button>
      </template>
    </div>

    <el-table
      v-loading="loading"
      :data="rows"
      row-key="id"
      class="notice-table"
      @row-click="openDetail"
    >
      <el-table-column label="发布日期" width="112">
        <template #default="{ row }">
          <span class="mono">{{ dash(row.publishDate) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="标题" min-width="360">
        <template #default="{ row }">
          <div class="title-cell">
            <span class="notice-title">{{ row.title }}</span>
            <el-tag v-if="row.external" size="small" type="warning" effect="plain">外链</el-tag>
          </div>
          <div v-if="row.excerpt" class="excerpt">{{ row.excerpt }}</div>
        </template>
      </el-table-column>
      <el-table-column label="来源" width="170" show-overflow-tooltip>
        <template #default="{ row }">{{ dash(row.source) }}</template>
      </el-table-column>
      <el-table-column label="字数" width="84" align="right">
        <template #default="{ row }">
          {{ row.contentLength ? Number(row.contentLength).toLocaleString() : '—' }}
        </template>
      </el-table-column>
      <el-table-column label="最近抓取" width="156">
        <template #default="{ row }">
          <span class="mono muted">{{ dash(row.lastCrawledAt) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="" width="74" align="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="openDetail(row)">查看</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无通知公告；管理员可点击“立即增量爬取”抓取数据" />
      </template>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="query.page"
        v-model:page-size="query.size"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="load()"
        @size-change="() => { query.page = 1; load() }"
      />
    </div>

    <div class="section-head">
      <div>
        <h3>爬取执行记录</h3>
        <p class="sub">最近 10 次手工/定时爬取；运行中每 3 秒自动刷新。</p>
      </div>
      <el-button size="small" :loading="runsLoading" @click="loadRuns()">刷新记录</el-button>
    </div>

    <el-table v-loading="runsLoading" :data="runs" row-key="id">
      <el-table-column label="#" width="64">
        <template #default="{ row }"><span class="mono">#{{ row.id }}</span></template>
      </el-table-column>
      <el-table-column label="触发" width="76">
        <template #default="{ row }">{{ runTriggerLabel(row.triggerType) }}</template>
      </el-table-column>
      <el-table-column label="模式" width="70">
        <template #default="{ row }">{{ runModeLabel(row.mode) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="92">
        <template #default="{ row }">
          <el-tag size="small" :type="runStatusType(row.status)" effect="plain">
            {{ runStatusLabel(row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="抓取结果" min-width="240" show-overflow-tooltip>
        <template #default="{ row }">{{ runStats(row) }}</template>
      </el-table-column>
      <el-table-column label="操作人" width="120" show-overflow-tooltip>
        <template #default="{ row }"><span class="mono">{{ dash(row.operator) }}</span></template>
      </el-table-column>
      <el-table-column label="时间" width="190">
        <template #default="{ row }">
          <div class="time-cell">
            <span class="mono">{{ dash(row.startedAt) }}</span>
            <span class="mono muted">→ {{ row.finishedAt || '进行中' }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="失败原因" min-width="160" show-overflow-tooltip>
        <template #default="{ row }">
          <span v-if="row.errorMessage" class="danger-text">{{ row.errorMessage }}</span>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无执行记录" />
      </template>
    </el-table>
  </div>

  <el-dialog
    v-model="scheduleDialog"
    title="定时爬取配置"
    width="540px"
    :close-on-click-modal="false"
  >
    <div class="schedule-form">
      <div class="form-row">
        <div class="form-label">启用定时爬取</div>
        <div class="switch-row">
          <el-switch v-model="scheduleForm.enabled" />
          <span class="muted">
            {{ scheduleForm.enabled ? '按 Cron 自动增量爬取并入库' : '停用后不再自动爬取，仍可手动触发' }}
          </span>
        </div>
      </div>
      <div class="form-row">
        <div class="form-label">Cron 表达式（6 位：秒 分 时 日 月 周，Asia/Shanghai）</div>
        <el-input
          v-model="scheduleForm.cron"
          placeholder="0 0 8 * * *"
          maxlength="64"
          clearable
          :disabled="!scheduleForm.enabled"
          class="mono"
          @keyup.enter="saveSchedule"
        />
        <div class="preset-row">
          <el-button
            v-for="preset in cronPresets"
            :key="preset.expr"
            size="small"
            plain
            :type="scheduleForm.cron.trim() === preset.expr ? 'primary' : undefined"
            :disabled="!scheduleForm.enabled"
            @click="scheduleForm.cron = preset.expr"
          >
            {{ preset.label }}
          </el-button>
        </div>
        <div class="muted">
          例如 <span class="mono">0 0 8 * * *</span> 表示每天 08:00 自动增量爬取；
          <span class="mono">0 0 */6 * * *</span> 表示每 6 小时一次。
        </div>
      </div>
      <div class="next-run">
        <span class="meta-label">当前下次执行时间</span>
        <span class="mono">
          {{ schedule?.enabled && schedule?.nextRunAt ? schedule.nextRunAt : '未启用 / 尚未计算' }}
        </span>
        <span v-if="schedule?.updatedBy" class="muted">
          （最近修改：{{ schedule.updatedBy }} · {{ dash(schedule.updatedAt) }}）
        </span>
      </div>
    </div>
    <template #footer>
      <el-button @click="scheduleDialog = false">取消</el-button>
      <el-button type="primary" :loading="scheduleSaving" @click="saveSchedule">保存配置</el-button>
    </template>
  </el-dialog>

  <el-drawer v-model="drawerVisible" title="公告详情" size="620px" destroy-on-close>
    <div v-loading="detailLoading" class="drawer-body">
      <template v-if="detail">
        <div class="detail-head">
          <h3>{{ detail.title }}</h3>
          <el-tag v-if="detail.external" size="small" type="warning" effect="plain">外链公告</el-tag>
        </div>
        <div class="meta-grid">
          <div>
            <span class="meta-label">发布日期</span>
            <span class="mono">{{ dash(detail.publishDate) }}</span>
          </div>
          <div>
            <span class="meta-label">来源</span>
            <span>{{ dash(detail.source) }}</span>
          </div>
          <div>
            <span class="meta-label">正文字数</span>
            <span>{{ detail.contentLength || 0 }}</span>
          </div>
          <div>
            <span class="meta-label">最近抓取</span>
            <span class="mono">{{ dash(detail.lastCrawledAt) }}</span>
          </div>
          <div class="wide">
            <span class="meta-label">原文链接</span>
            <a :href="detail.url" target="_blank" rel="noopener noreferrer" class="source-link">
              {{ detail.url }}
            </a>
          </div>
        </div>

        <el-alert
          v-if="detail.external"
          type="info"
          :closable="false"
          show-icon
          title="该公告为外部链接，仅抓取了列表元信息，没有正文；请点击原文链接查看。"
        />
        <template v-else>
          <el-alert
            v-if="!detail.content"
            type="info"
            :closable="false"
            show-icon
            title="该公告暂未抓取到正文。"
          />
          <div v-else class="content-box">{{ detail.content }}</div>
        </template>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.head-row .el-tag {
  flex-shrink: 0;
  margin-top: 2px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.stat-card {
  padding: 12px 14px;
  border: 1px solid #eef0f3;
  border-radius: 12px;
  background: #f9fafb;
  min-width: 0;
}

.stat-label {
  font-size: 12px;
  color: var(--ink3);
  margin-bottom: 6px;
}

.stat-value {
  font-size: 22px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.25;
  letter-spacing: -0.2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stat-value.small {
  font-size: 14px;
  line-height: 1.9;
  display: flex;
  align-items: center;
  gap: 6px;
}

.stat-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--ink2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #b9c0ca;
  flex-shrink: 0;
}

.status-dot.running {
  background: #e6a23c;
  box-shadow: 0 0 0 3px rgba(230, 162, 60, 0.2);
}

.notice-table :deep(.el-table__row) {
  cursor: pointer;
}

.title-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.notice-title {
  font-weight: 500;
  color: var(--ink);
}

.excerpt {
  margin-top: 3px;
  color: var(--ink2);
  font-size: 12px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin: 24px 0 10px;
  padding-top: 18px;
  border-top: 1px solid #eef0f3;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
  letter-spacing: -0.1px;
}

.section-head .sub {
  margin: 3px 0 0;
  color: var(--ink2);
  font-size: 12.5px;
}

.time-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.45;
}

.schedule-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.switch-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.preset-row .el-button {
  margin-left: 0;
}

.next-run {
  padding: 10px 12px;
  border-radius: 10px;
  background: #f9fafb;
  border: 1px solid #eef0f3;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 13px;
}

.drawer-body {
  min-height: 200px;
}

.detail-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
}

.detail-head h3 {
  margin: 0;
  font-size: 17px;
  line-height: 1.45;
  letter-spacing: -0.1px;
}

.detail-head .el-tag {
  flex-shrink: 0;
  margin-top: 4px;
}

.meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 16px;
  padding: 12px 14px;
  border: 1px solid #eef0f3;
  border-radius: 12px;
  background: #f9fafb;
  margin-bottom: 14px;
  font-size: 13px;
}

.meta-grid .wide {
  grid-column: 1 / -1;
}

.meta-label {
  display: block;
  font-size: 12px;
  color: var(--ink3);
  margin-bottom: 2px;
}

.source-link {
  color: #2563eb;
  word-break: break-all;
  text-decoration: none;
}

.source-link:hover {
  text-decoration: underline;
}

.content-box {
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fff;
  font-size: 13.5px;
  line-height: 1.8;
  color: #2b2f36;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 1100px) {
  .stat-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .head-row {
    flex-direction: column;
  }

  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>
