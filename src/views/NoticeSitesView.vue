<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  classifyNoticeArticles,
  crawlNoticeSite,
  crawlNoticeSites,
  createNoticePushTarget,
  deleteNoticePushTarget,
  getNoticeArticleClassifyStatus,
  getNoticeArticlePushStatus,
  getNoticePushConfig,
  getNoticeSiteArticle,
  getNoticeSiteOverview,
  isAdmin,
  listNoticeSiteArticles,
  listNoticeSiteRuns,
  listNoticeSites,
  pushNoticeArticles,
  updateNoticeArticleAiCategory,
  updateNoticePushTarget,
  updateNoticeSite,
  updateNoticeSiteSchedule,
} from '../api'
import { loadUser, state as session } from '../store'

const admin = computed(() => isAdmin(session.user))
const activeTab = ref('sites')

function emptyStats() {
  return {
    totalSites: 0,
    enabledSites: 0,
    crawledSites: 0,
    failedSites: 0,
    totalArticles: 0,
    classifiedArticles: 0,
    unclassifiedArticles: 0,
    latestPublishDate: null,
    lastCrawledAt: null,
  }
}

function emptyFacets() {
  return { levels: [], regions: [], categories: [], articleRegions: [], aiCategories: [] }
}

const overview = ref({
  stats: emptyStats(),
  facets: emptyFacets(),
  schedule: null,
  activeBatch: null,
  lastBatch: null,
  lastRun: null,
})
const stats = computed(() => overview.value.stats)
const facets = computed(() => overview.value.facets)
const schedule = computed(() => overview.value.schedule)
const activeBatch = computed(() => overview.value.activeBatch)
const lastBatch = computed(() => overview.value.lastBatch)
const lastRun = computed(() => overview.value.lastRun)

const overviewLoading = ref(false)

function dash(value) {
  return value === null || value === undefined || value === '' ? '—' : value
}

const ATTACHMENT_RE = /\.(pdf|docx?|xlsx?|xlsm|pptx?|wps|ofd|zip|rar|7z|gz|tar|txt|csv|et|dps)(?:$|[?#])/i

function isAttachmentUrl(url) {
  return ATTACHMENT_RE.test(url || '')
}

function externalLabel(url) {
  return isAttachmentUrl(url) ? '附件链接' : '外链'
}

function applyOverview(data) {
  const d = data || {}
  overview.value = {
    stats: { ...emptyStats(), ...(d.stats || {}) },
    facets: { ...emptyFacets(), ...(d.facets || {}) },
    schedule: d.schedule ?? null,
    activeBatch: d.activeBatch ?? null,
    lastBatch: d.lastBatch ?? null,
    lastRun: d.lastRun ?? null,
  }
}

async function loadOverview(silent = false) {
  if (!silent) overviewLoading.value = true
  try {
    const data = await getNoticeSiteOverview()
    applyOverview(data)
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) overviewLoading.value = false
  }
}

// ---------- 站点清单 ----------

const sitesLoading = ref(false)
const sites = ref([])
const sitesTotal = ref(0)
const selectedSites = ref([])
const siteQuery = reactive({ page: 1, size: 20 })
const siteFilters = reactive({
  level: '',
  region: '',
  category: '',
  keyword: '',
  enabled: '',
  status: '',
})
const toggling = reactive({})
const crawlingId = ref(null)
const allSiteOptions = ref([])

const levelOptions = computed(() =>
  facets.value.levels?.length ? facets.value.levels : ['国家级', '省级', '地市级'],
)

function siteParams() {
  const params = { page: siteQuery.page, size: siteQuery.size }
  for (const key of ['level', 'region', 'category', 'status']) {
    if (siteFilters[key]) params[key] = siteFilters[key]
  }
  if (siteFilters.keyword.trim()) params.keyword = siteFilters.keyword.trim()
  if (siteFilters.enabled !== '') params.enabled = siteFilters.enabled
  return params
}

async function loadSites(silent = false) {
  if (!silent) sitesLoading.value = true
  try {
    const data = await listNoticeSites(siteParams())
    sites.value = data.items || []
    sitesTotal.value = data.total || 0
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) sitesLoading.value = false
  }
}

async function loadSiteOptions() {
  try {
    const first = await listNoticeSites({ page: 1, size: 100 })
    let items = first.items || []
    const total = first.total || 0
    if (total > items.length) {
      const rest = await listNoticeSites({ page: 2, size: 100 })
      items = items.concat(rest.items || [])
    }
    allSiteOptions.value = items
  } catch {
    // 站点下拉仅用于筛选，失败不阻断页面
  }
}

function searchSites() {
  siteQuery.page = 1
  selectedSites.value = []
  loadSites()
}

function resetSiteFilters() {
  siteFilters.level = ''
  siteFilters.region = ''
  siteFilters.category = ''
  siteFilters.keyword = ''
  siteFilters.enabled = ''
  siteFilters.status = ''
  siteQuery.page = 1
  selectedSites.value = []
  loadSites()
}

function statusLabel(value) {
  return (
    { NEVER: '未抓取', RUNNING: '抓取中', SUCCEEDED: '成功', FAILED: '失败' }[value] || '未抓取'
  )
}

function statusType(value) {
  return { RUNNING: 'warning', SUCCEEDED: 'success', FAILED: 'danger' }[value] || 'info'
}

function siteBusy(row) {
  return row.lastStatus === 'RUNNING' || overview.value.activeBatch != null
}

async function toggleEnabled(row, value) {
  toggling[row.id] = true
  try {
    const saved = await updateNoticeSite(row.id, { enabled: value })
    Object.assign(row, saved)
    ElMessage.success(saved.enabled ? `已启用「${row.siteName}」` : `已停用「${row.siteName}」`)
    loadOverview(true)
  } catch (error) {
    ElMessage.error(error.message)
    loadSites(true)
  } finally {
    toggling[row.id] = false
  }
}

async function startSiteCrawl(row) {
  crawlingId.value = row.id
  try {
    await crawlNoticeSite(row.id, { mode: 'incremental' })
    ElMessage.success(`已开始爬取「${row.siteName}」`)
    row.lastStatus = 'RUNNING'
    await Promise.all([loadOverview(true), loadRuns(true)])
    syncPolling()
  } catch (error) {
    if (error.code === 'NOTICE_SITE_CRAWL_RUNNING') {
      ElMessage.warning(error.message)
      await Promise.all([loadOverview(true), loadRuns(true), loadSites(true)])
      syncPolling()
    } else {
      ElMessage.error(error.message)
    }
  } finally {
    crawlingId.value = null
  }
}

// ---------- 编辑站点 ----------

const editDialog = ref(false)
const editSaving = ref(false)
const editForm = reactive({
  id: null,
  siteName: '',
  crawlUrl: '',
  enabled: true,
  maxItems: 10,
  channelType: 'GENERIC',
  publishSince: '',
})

const defaultPublishSince = computed(() => {
  const now = new Date()
  const year = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1
  return `${year}-10-01`
})

function openEdit(row) {
  Object.assign(editForm, {
    id: row.id,
    siteName: row.siteName || '',
    crawlUrl: row.crawlUrl || '',
    enabled: !!row.enabled,
    maxItems: row.maxItems || 10,
    channelType: row.channelType || 'GENERIC',
    publishSince: row.publishSince || '',
  })
  editDialog.value = true
}

async function saveEdit() {
  const siteName = editForm.siteName.trim()
  const crawlUrl = editForm.crawlUrl.trim()
  if (!siteName) {
    ElMessage.warning('请填写网站名称')
    return
  }
  if (!/^https?:\/\//i.test(crawlUrl)) {
    ElMessage.warning('抓取地址需以 http:// 或 https:// 开头')
    return
  }
  editSaving.value = true
  try {
    const saved = await updateNoticeSite(editForm.id, {
      siteName,
      crawlUrl,
      enabled: editForm.enabled,
      maxItems: Number(editForm.maxItems),
      channelType: editForm.channelType,
      publishSince: editForm.publishSince || '',
    })
    const index = sites.value.findIndex((item) => item.id === saved.id)
    if (index >= 0) sites.value[index] = { ...sites.value[index], ...saved }
    const option = allSiteOptions.value.find((item) => item.id === saved.id)
    if (option) Object.assign(option, saved)
    editDialog.value = false
    ElMessage.success('站点配置已保存')
    loadOverview(true)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    editSaving.value = false
  }
}

// ---------- 批量爬取 ----------

const batchDialog = ref(false)
const batchSubmitting = ref(false)
const batchForm = reactive({ scope: 'all', mode: 'incremental', publishSince: '' })

const enabledSiteCount = computed(() => stats.value.enabledSites || 0)

function openBatch() {
  batchForm.scope = selectedSites.value.length ? 'selected' : 'all'
  batchForm.mode = 'incremental'
  batchForm.publishSince = ''
  batchDialog.value = true
}

async function submitBatch() {
  if (batchForm.scope === 'selected' && !selectedSites.value.length) {
    ElMessage.warning('请先在站点清单中勾选要爬取的站点')
    return
  }
  if (batchForm.mode === 'full') {
    try {
      await ElMessageBox.confirm(
        '全量爬取会重新抓取所选站点的列表与全部详情，耗时较长；期间其他批量任务会被拒绝。确定继续？',
        '全量爬取确认',
        { type: 'warning', confirmButtonText: '开始全量爬取', cancelButtonText: '取消' },
      )
    } catch {
      return
    }
  }
  const payload = { mode: batchForm.mode }
  if (batchForm.scope === 'selected') {
    payload.siteIds = selectedSites.value.map((item) => item.id)
  }
  if (batchForm.publishSince) {
    payload.publishSince = batchForm.publishSince
  }
  batchSubmitting.value = true
  try {
    const res = await crawlNoticeSites(payload)
    batchDialog.value = false
    ElMessage.success(`已开始批量爬取 ${res.total} 个站点（每 3 秒刷新进度）`)
    await Promise.all([loadOverview(true), loadRuns(true), loadSites(true)])
    syncPolling()
  } catch (error) {
    if (error.code === 'NOTICE_SITE_BATCH_RUNNING') {
      ElMessage.warning(error.message)
      batchDialog.value = false
      await Promise.all([loadOverview(true), loadRuns(true)])
      syncPolling()
    } else {
      ElMessage.error(error.message)
    }
  } finally {
    batchSubmitting.value = false
  }
}

// ---------- 批量进度 ----------

const batchDone = computed(() => {
  const b = activeBatch.value
  return b ? (b.succeeded || 0) + (b.failed || 0) : 0
})

const batchPercent = computed(() => {
  const b = activeBatch.value
  if (!b || !b.total) return 0
  return Math.min(100, Math.round((batchDone.value / b.total) * 100))
})

const batchSummary = computed(() => {
  const b = lastBatch.value
  if (!b) return ''
  return `最近一次批量：共 ${b.total} 个站点，成功 ${b.succeeded}，失败 ${b.failed}${
    b.finishedAt ? `，完成于 ${b.finishedAt}` : ''
  }`
})

// ---------- 抓取内容 ----------

const articlesLoading = ref(false)
const articles = ref([])
const articlesTotal = ref(0)
const articleQuery = reactive({ page: 1, size: 20 })
const articleFilters = reactive({ siteId: null, keyword: '', source: '', region: '', aiCategory: '' })
const articleDateRange = ref([])

const classifyStatus = ref({
  running: false,
  total: 0,
  processed: 0,
  succeeded: 0,
  failed: 0,
  articleTotal: 0,
  classified: 0,
  unclassified: 0,
  labels: [],
  message: '',
  error: null,
  finishedAt: null,
  endpointUrl: '',
  endpointSource: '',
  tokenConfigured: true,
})
const classifyLoading = ref(false)
let classifyPollTimer = null

const articleRegionOptions = computed(() => facets.value.articleRegions || [])
const aiCategoryOptions = computed(() => {
  const labels = facets.value.aiCategories?.length
    ? facets.value.aiCategories
    : classifyStatus.value.labels || []
  return [
    ...labels.map((label) => ({ label, value: label })),
    { label: '待 AI 识别', value: '__PENDING__' },
    { label: '未命中分类', value: '__NONE__' },
  ]
})
const aiCategoryEditOptions = computed(() => {
  const labels = classifyStatus.value.labels?.length
    ? classifyStatus.value.labels
    : facets.value.aiCategories || []
  return [...new Set(labels)].map((label) => ({ label, value: label }))
})
const classifyPercent = computed(() => {
  const s = classifyStatus.value
  if (!s.total) return s.running ? 0 : 100
  return Math.min(100, Math.round((s.processed / s.total) * 100))
})
const classifySummary = computed(() => {
  const s = classifyStatus.value
  const base = `AI分类：已识别 ${Number(s.classified || 0).toLocaleString()} / ${Number(
    s.articleTotal || 0,
  ).toLocaleString()} 篇`
  if (s.running) {
    const progress = s.message || `正在识别 ${s.processed}/${s.total} 篇`
    return `${base} · ${progress}`
  }
  if (s.finishedAt && s.message) return `${base} · ${s.message}`
  if (s.unclassified > 0) return `${base} · 还有 ${s.unclassified} 篇待识别`
  return base
})

function categoryList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function articleParams() {
  const params = { page: articleQuery.page, size: articleQuery.size }
  if (articleFilters.siteId) params.siteId = articleFilters.siteId
  if (articleFilters.keyword.trim()) params.keyword = articleFilters.keyword.trim()
  if (articleFilters.source.trim()) params.source = articleFilters.source.trim()
  if (articleFilters.region) params.region = articleFilters.region
  if (articleFilters.aiCategory) params.aiCategory = articleFilters.aiCategory
  if (articleDateRange.value?.[0]) params.dateFrom = articleDateRange.value[0]
  if (articleDateRange.value?.[1]) params.dateTo = articleDateRange.value[1]
  return params
}

async function loadArticles(silent = false) {
  if (!silent) articlesLoading.value = true
  try {
    const data = await listNoticeSiteArticles(articleParams())
    articles.value = data.items || []
    articlesTotal.value = data.total || 0
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) articlesLoading.value = false
  }
}

function searchArticles() {
  articleQuery.page = 1
  loadArticles()
}

function resetArticleFilters() {
  articleFilters.siteId = null
  articleFilters.keyword = ''
  articleFilters.source = ''
  articleFilters.region = ''
  articleFilters.aiCategory = ''
  articleDateRange.value = []
  articleQuery.page = 1
  loadArticles()
}

function viewSiteArticles(row) {
  articleFilters.siteId = row.id
  articleFilters.keyword = ''
  articleFilters.source = ''
  articleFilters.region = ''
  articleFilters.aiCategory = ''
  articleDateRange.value = []
  articleQuery.page = 1
  activeTab.value = 'articles'
}

async function loadClassifyStatus(silent = true) {
  try {
    const data = await getNoticeArticleClassifyStatus()
    classifyStatus.value = { ...classifyStatus.value, ...(data || {}) }
    if (data?.running) startClassifyPolling()
    else stopClassifyPolling()
    return data
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
    return null
  }
}

function stopClassifyPolling() {
  if (classifyPollTimer) {
    clearInterval(classifyPollTimer)
    classifyPollTimer = null
  }
}

function startClassifyPolling() {
  if (classifyPollTimer) return
  classifyPollTimer = setInterval(async () => {
    const data = await loadClassifyStatus(true)
    if (data && !data.running) {
      stopClassifyPolling()
      if (data.failed > 0) {
        ElMessage.warning(`AI 识别分类完成：成功 ${data.succeeded} 篇，失败 ${data.failed} 篇`)
      } else {
        ElMessage.success(`AI 识别分类完成：共 ${data.succeeded} 篇`)
      }
      await Promise.all([loadArticles(true), loadOverview(true)])
    }
  }, 1500)
}

async function startClassify() {
  if (!admin.value || classifyStatus.value.running) return
  classifyLoading.value = true
  try {
    const data = await classifyNoticeArticles({ force: false })
    classifyStatus.value = { ...classifyStatus.value, ...(data || {}) }
    if (data?.running) {
      ElMessage.success('已开始 AI 识别分类，正在逐篇分析，可在列表中查看实时结果')
      startClassifyPolling()
    } else {
      ElMessage.info(data?.message || '没有待识别的文章')
      await Promise.all([loadArticles(true), loadOverview(true)])
    }
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    classifyLoading.value = false
  }
}

// ---------- 资讯推送 ----------

const pushStatus = ref({
  configured: false,
  running: false,
  total: 0,
  processed: 0,
  succeeded: 0,
  failed: 0,
  message: '',
  error: null,
  finishedAt: null,
  tokenConfigured: true,
  targets: [],
})
const pushLoading = ref(false)
let pushPollTimer = null

const pushTargets = computed(() => pushStatus.value.targets || [])
const enabledPushTargets = computed(() =>
  pushTargets.value.filter((t) => t.enabled && t.configured),
)
const hasAnyPushed = computed(() =>
  pushTargets.value.some((t) => Number(t.pushedDocuments || 0) > 0),
)

const pushPercent = computed(() => {
  const s = pushStatus.value
  if (!s.total) return s.running ? 0 : 100
  return Math.min(100, Math.round((s.processed / s.total) * 100))
})

function targetPercent(t) {
  if (!t.total) return t.running ? 0 : 100
  return Math.min(100, Math.round((t.processed / t.total) * 100))
}

const pushSummary = computed(() => {
  const s = pushStatus.value
  const targets = s.targets || []
  const enabled = targets.filter((t) => t.enabled && t.configured)
  const base = `资讯推送：共 ${targets.length} 个目标（启用 ${enabled.length} 个）`
  if (s.tokenConfigured === false) return `${base} · 未配置推送令牌`
  if (!targets.length) return `${base} · 未配置推送目标`
  if (!enabled.length) return `${base} · 没有启用的推送目标`
  if (s.running) return `${base} · ${s.message || `正在推送 ${s.processed}/${s.total} 条文档`}`
  if (s.finishedAt && s.message) return `${base} · ${s.message}`
  return base
})

function targetSummary(t) {
  return `已推送 ${Number(t.pushedArticles || 0).toLocaleString()} / ${Number(
    t.eligibleArticles || 0,
  ).toLocaleString()} 篇（${Number(t.pushedDocuments || 0).toLocaleString()} 条分类记录）`
}

function targetStatusText(t) {
  if (t.running) return t.message || `正在推送 ${t.processed}/${t.total} 条文档`
  if (t.finishedAt && t.message) return t.message
  if (t.failedDocuments > 0) return `有 ${t.failedDocuments} 条失败记录可重新推送`
  return ''
}

// ---------- 推送目标配置 ----------

const pushConfigDialog = ref(false)
const pushConfigLoading = ref(false)
const pushConfigMeta = reactive({ tokenConfigured: true })
const configTargets = ref([])
const targetFormVisible = ref(false)
const targetSaving = ref(false)
const targetForm = reactive({ id: null, name: '', endpointUrl: '', enabled: true })

function applyPushConfig(data) {
  const targets = data?.targets || []
  configTargets.value = targets
  pushConfigMeta.tokenConfigured = data?.tokenConfigured !== false
  pushStatus.value = {
    ...pushStatus.value,
    tokenConfigured: data?.tokenConfigured !== false,
    configured: data?.tokenConfigured !== false && targets.some((t) => t.enabled && t.configured),
    endpointUrl: data?.endpointUrl || targets[0]?.endpointUrl || '',
    endpointSource: data?.source || targets[0]?.source || '',
  }
}

async function openPushConfig() {
  pushConfigDialog.value = true
  pushConfigLoading.value = true
  targetFormVisible.value = false
  try {
    const data = await getNoticePushConfig()
    applyPushConfig(data)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    pushConfigLoading.value = false
  }
}

function startCreateTarget() {
  Object.assign(targetForm, { id: null, name: '', endpointUrl: '', enabled: true })
  targetFormVisible.value = true
}

function startEditTarget(t) {
  Object.assign(targetForm, {
    id: t.id,
    name: t.name || '',
    endpointUrl: t.endpointUrl || '',
    enabled: t.enabled !== false,
  })
  targetFormVisible.value = true
}

function cancelTargetForm() {
  targetFormVisible.value = false
}

async function saveTarget() {
  const name = targetForm.name.trim()
  const endpointUrl = targetForm.endpointUrl.trim()
  if (!name) {
    ElMessage.warning('请填写推送目标名称')
    return
  }
  if (!endpointUrl) {
    ElMessage.warning('请填写推送端点地址')
    return
  }
  if (!/^https?:\/\//i.test(endpointUrl)) {
    ElMessage.warning('推送端点地址需以 http:// 或 https:// 开头')
    return
  }
  targetSaving.value = true
  try {
    const payload = { name, endpointUrl, enabled: targetForm.enabled }
    const saved = targetForm.id
      ? await updateNoticePushTarget(targetForm.id, payload)
      : await createNoticePushTarget(payload)
    applyPushConfig(saved)
    targetFormVisible.value = false
    ElMessage.success(targetForm.id ? '推送目标已更新，后续推送立即生效' : '推送目标已新增，后续推送立即生效')
    await loadPushStatus(true)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    targetSaving.value = false
  }
}

async function toggleTarget(t) {
  try {
    const saved = await updateNoticePushTarget(t.id, { enabled: !t.enabled })
    applyPushConfig(saved)
    ElMessage.success(t.enabled ? '推送目标已停用' : '推送目标已启用')
    await loadPushStatus(true)
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function removeTarget(t) {
  try {
    await ElMessageBox.confirm(
      `确认删除推送目标“${t.name}”？已推送记录会保留，重新添加相同端点后仍可继续增量推送。`,
      '删除推送目标',
      { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning' },
    )
  } catch {
    return
  }
  try {
    const saved = await deleteNoticePushTarget(t.id)
    applyPushConfig(saved)
    if (targetForm.id === t.id) targetFormVisible.value = false
    ElMessage.success('推送目标已删除')
    await loadPushStatus(true)
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function loadPushStatus(silent = true) {
  try {
    const data = await getNoticeArticlePushStatus()
    pushStatus.value = { ...pushStatus.value, ...(data || {}) }
    if (data?.running) startPushPolling()
    else stopPushPolling()
    return data
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
    return null
  }
}

function stopPushPolling() {
  if (pushPollTimer) {
    clearInterval(pushPollTimer)
    pushPollTimer = null
  }
}

function startPushPolling() {
  if (pushPollTimer) return
  pushPollTimer = setInterval(async () => {
    const data = await loadPushStatus(true)
    if (data && !data.running) {
      stopPushPolling()
      if (data.failed > 0) {
        ElMessage.warning(data.message || `资讯推送完成：成功 ${data.succeeded} 条，失败 ${data.failed} 条`)
      } else {
        ElMessage.success(data.message || `资讯推送完成：共 ${data.succeeded} 条文档`)
      }
      await Promise.all([loadPushStatus(true), loadOverview(true)])
    }
  }, 1500)
}

async function startPush(force = false, target = null) {
  if (!admin.value || pushStatus.value.running) return
  if (pushStatus.value.tokenConfigured === false) {
    ElMessage.warning('未配置资讯推送令牌，请联系管理员配置环境变量后重试')
    return
  }
  if (!target && !enabledPushTargets.value.length) {
    ElMessage.warning('没有启用的推送目标，请先在“推送配置”中维护')
    return
  }
  if (target && (!target.enabled || !target.configured)) {
    ElMessage.warning('该推送目标已停用或未配置端点')
    return
  }
  const label = target ? `目标“${target.name}”` : '全部启用目标'
  try {
    await ElMessageBox.confirm(
      force
        ? `将忽略已推送记录，把全部带正文的资讯重新推送到${label}。是否继续？`
        : `将把尚未推送或内容有变化的 AI 分类记录增量推送到${label}；已成功且内容未变化的记录会自动跳过。是否继续？`,
      force ? '全量重推资讯' : '推送资讯',
      { confirmButtonText: force ? '确认重推' : '开始推送', cancelButtonText: '取消', type: 'warning' },
    )
  } catch {
    return
  }
  pushLoading.value = true
  try {
    const body = { force }
    if (target) body.targetId = target.targetId
    const data = await pushNoticeArticles(body)
    pushStatus.value = { ...pushStatus.value, ...(data || {}) }
    if (data?.running) {
      ElMessage.success('已开始推送资讯，可在状态栏查看实时进度')
      startPushPolling()
    } else {
      ElMessage.info(data?.message || '没有待推送内容')
      await loadPushStatus(true)
    }
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    pushLoading.value = false
  }
}

// ---------- 内容详情 ----------

const drawerVisible = ref(false)
const detailLoading = ref(false)
const detail = ref(null)
const categoryEditVisible = ref(false)
const categorySaving = ref(false)
const editedCategories = ref([])

const pushDisabledReason = computed(() => {
  if (pushStatus.value.tokenConfigured === false) return '未配置推送令牌'
  if (!pushStatus.value.configured) return '请先在“推送配置”中维护启用目标'
  if (pushStatus.value.running) return '已有推送任务正在运行'
  return ''
})
const canPushArticle = computed(() => admin.value && !pushDisabledReason.value && !pushLoading.value)

async function openArticle(row, editMode = false) {
  drawerVisible.value = true
  detailLoading.value = true
  detail.value = null
  categoryEditVisible.value = false
  try {
    detail.value = await getNoticeSiteArticle(row.id)
    if (editMode) startEditArticleCategory()
  } catch (error) {
    ElMessage.error(error.message)
    drawerVisible.value = false
  } finally {
    detailLoading.value = false
  }
}

function startEditArticleCategory() {
  if (!admin.value || !detail.value) return
  editedCategories.value = categoryList(detail.value.aiCategory)
  categoryEditVisible.value = true
}

function cancelEditArticleCategory() {
  categoryEditVisible.value = false
  editedCategories.value = []
}

function applyUpdatedArticle(updated) {
  if (!updated) return
  const idx = articles.value.findIndex((item) => item.id === updated.id)
  if (idx >= 0) {
    articles.value[idx] = {
      ...articles.value[idx],
      aiCategory: updated.aiCategory || '',
      aiClassifiedAt: updated.aiClassifiedAt || null,
    }
  }
}

async function pushArticle(articleId, { silentSuccess = false } = {}) {
  if (!canPushArticle.value) {
    const reason = pushDisabledReason.value || '当前无法推送'
    if (!silentSuccess) ElMessage.warning(reason)
    return { ok: false, error: reason }
  }
  pushLoading.value = true
  try {
    const data = await pushNoticeArticles({ articleId, force: false })
    pushStatus.value = { ...pushStatus.value, ...(data || {}) }
    if (data?.running) {
      if (!silentSuccess) ElMessage.success('已开始推送本篇文章')
      startPushPolling()
    } else if (!silentSuccess) {
      ElMessage.info(data?.message || '没有待推送内容')
    }
    if (!data?.running) await loadPushStatus(true)
    return { ok: true, started: !!data?.running, message: data?.message || '' }
  } catch (error) {
    return { ok: false, error: error.message }
  } finally {
    pushLoading.value = false
  }
}

async function pushCurrentArticle() {
  if (!detail.value) return
  const result = await pushArticle(detail.value.id)
  if (!result.ok) ElMessage.error(`推送失败：${result.error}`)
}

async function saveArticleCategory(pushAfter = false) {
  if (!admin.value || !detail.value || categorySaving.value) return
  const labels = [...new Set(editedCategories.value.filter(Boolean))]
  if (!labels.length) {
    ElMessage.warning('请至少选择一个 AI 分类')
    return
  }
  if (pushAfter && !canPushArticle.value) {
    ElMessage.warning(pushDisabledReason.value || '当前无法推送')
    return
  }
  const before = categoryList(detail.value.aiCategory)
  const changed = labels.length !== before.length || labels.some((label) => !before.includes(label))
  if (!changed && !pushAfter) {
    cancelEditArticleCategory()
    ElMessage.info('AI 分类未修改')
    return
  }
  categorySaving.value = true
  let saved = detail.value
  if (changed) {
    try {
      saved = await updateNoticeArticleAiCategory(detail.value.id, labels)
      detail.value = saved
      applyUpdatedArticle(saved)
      cancelEditArticleCategory()
      await Promise.all([loadArticles(true), loadOverview(true), loadClassifyStatus(true)])
    } catch (error) {
      ElMessage.error(error.message)
      return
    } finally {
      categorySaving.value = false
    }
  } else {
    cancelEditArticleCategory()
  }
  if (!pushAfter) {
    ElMessage.success(changed ? 'AI 分类已保存' : 'AI 分类未修改')
    return
  }
  categorySaving.value = true
  try {
    const result = await pushArticle(saved.id, { silentSuccess: true })
    if (!result.ok) {
      ElMessage.warning(changed ? `AI 分类已保存，但推送失败：${result.error}` : `推送失败：${result.error}`)
    } else if (result.started) {
      ElMessage.success(changed ? 'AI 分类已保存，已开始推送本篇文章' : '已开始推送本篇文章')
    } else {
      ElMessage.info(changed
        ? `AI 分类已保存；${result.message || '没有待推送内容'}`
        : (result.message || '没有待推送内容'))
    }
  } finally {
    categorySaving.value = false
  }
}

// ---------- 执行记录 ----------

const runsLoading = ref(false)
const runs = ref([])
const runStatusFilter = ref('')

async function loadRuns(silent = false) {
  if (!silent) runsLoading.value = true
  try {
    const params = { limit: 50 }
    if (runStatusFilter.value) params.status = runStatusFilter.value
    const data = await listNoticeSiteRuns(params)
    runs.value = data.items || []
  } catch (error) {
    if (!silent) ElMessage.error(error.message)
  } finally {
    if (!silent) runsLoading.value = false
  }
}

function runTriggerLabel(value) {
  return { MANUAL: '手工', SCHEDULE: '定时' }[value] || value || '—'
}

function runModeLabel(value) {
  return { INCREMENTAL: '增量', FULL: '全量' }[value] || value || '—'
}

function runStatusLabel(value) {
  return { QUEUED: '排队中', RUNNING: '运行中', SUCCEEDED: '成功', FAILED: '失败' }[value] || value || '—'
}

function runStats(row) {
  if (!row) return '—'
  if (row.status === 'QUEUED') return '等待执行…'
  if (row.status === 'RUNNING') return '抓取进行中…'
  const parts = [
    `列表 ${row.listTotal} 条`,
    `新增 ${row.inserted}`,
    `更新 ${row.updated}`,
  ]
  if (row.pagesTotal > 1) parts.unshift(`${row.pagesTotal} 页`)
  if (row.external) parts.push(`外链 ${row.external}`)
  if (row.detailFailed) parts.push(`详情失败 ${row.detailFailed}`)
  return parts.join(' / ')
}

// ---------- 定时配置 ----------

const scheduleDialog = ref(false)
const scheduleSaving = ref(false)
const scheduleForm = reactive({ enabled: true, cron: '0 30 8 * * *' })
const cronPresets = [
  { label: '每天 08:30', expr: '0 30 8 * * *' },
  { label: '每天 00:00', expr: '0 0 0 * * *' },
  { label: '每天 08:00', expr: '0 0 8 * * *' },
  { label: '每 6 小时', expr: '0 0 */6 * * *' },
  { label: '每周一 08:30', expr: '0 30 8 * * MON' },
]

function openSchedule() {
  const current = overview.value.schedule
  scheduleForm.enabled = current ? !!current.enabled : true
  scheduleForm.cron = current?.cron || '0 30 8 * * *'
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
    const saved = await updateNoticeSiteSchedule({ enabled: scheduleForm.enabled, cron })
    overview.value = { ...overview.value, schedule: saved }
    scheduleDialog.value = false
    ElMessage.success(
      saved.enabled
        ? `定时爬取已保存，下次执行：${saved.nextRunAt || '待计算'}`
        : '已停用定时爬取',
    )
    loadOverview(true)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    scheduleSaving.value = false
  }
}

// ---------- 轮询 ----------

let pollTimer = null
let polling = false

function isBusy() {
  if (overview.value.activeBatch) return true
  return runs.value.some((run) => run.status === 'QUEUED' || run.status === 'RUNNING')
}

function syncPolling() {
  if (isBusy()) {
    if (!pollTimer) pollTimer = setInterval(pollTick, 3000)
  } else if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function pollTick() {
  if (polling) return
  polling = true
  try {
    const wasActive = isBusy()
    await loadOverview(true)
    await loadRuns(true)
    if (wasActive && !isBusy()) {
      ElMessage.success('爬取任务已完成，数据已刷新')
      await Promise.all([loadSites(true), loadArticles(true), loadOverview(true)])
    }
  } catch {
    // 轮询失败静默，等待下次重试
  } finally {
    polling = false
    syncPolling()
  }
}

async function refreshAll() {
  await Promise.all([
    loadOverview(),
    loadSites(),
    loadArticles(true),
    loadRuns(true),
    loadSiteOptions(),
    loadClassifyStatus(true),
    loadPushStatus(true),
  ])
  syncPolling()
}

watch(activeTab, (tab) => {
  if (tab === 'articles') {
    loadArticles(true)
    loadClassifyStatus(true)
    loadPushStatus(true)
  }
  if (tab === 'runs') loadRuns(true)
  if (tab === 'sites') loadSites(true)
})

onMounted(async () => {
  if (!session.user) {
    try {
      await loadUser()
    } catch {
      // 路由守卫会处理未登录跳转
    }
  }
  await Promise.all([loadOverview(), loadSites(), loadRuns(), loadSiteOptions()])
  await Promise.all([loadArticles(true), loadClassifyStatus(true), loadPushStatus(true)])
  syncPolling()
})

onBeforeUnmount(() => {
  stopPolling()
  stopClassifyPolling()
  stopPushPolling()
})
</script>

<template>
  <div class="page-card">
    <div class="page-head">
      <div class="head-row">
        <div>
          <h2>公开公示网站</h2>
          <p class="sub">
            按清单维护 146 个公开公示网站（国家发改委/工信部/科技部重点栏目、各省市发展改革/工信/科技部门网站），
            支持修改抓取地址、启停站点、单站/批量爬取与定时任务；抓取结果按站点存入
            <span class="mono">inloe_notice_article</span>。
            <template v-if="!admin">当前账号为只读权限，站点维护与爬取由管理员操作。</template>
          </p>
        </div>
        <el-tag v-if="!admin" size="small" type="info" effect="plain">只读</el-tag>
        <el-tag v-else-if="activeBatch" size="small" type="warning" effect="light">
          批量爬取中 · 每 3 秒自动刷新
        </el-tag>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-label">站点总数</div>
        <div class="stat-value">{{ stats.totalSites }}</div>
        <div class="stat-sub">已启用 {{ stats.enabledSites }} 个</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">抓取内容</div>
        <div class="stat-value">{{ Number(stats.totalArticles || 0).toLocaleString() }}</div>
        <div class="stat-sub">最新发布 {{ dash(stats.latestPublishDate) }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">抓取覆盖</div>
        <div class="stat-value">{{ stats.crawledSites }}</div>
        <div class="stat-sub">
          失败 {{ stats.failedSites }} 个 · 共 {{ stats.totalSites }} 个站点
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">最近抓取</div>
        <div class="stat-value small">{{ dash(stats.lastCrawledAt) }}</div>
        <div class="stat-sub">
          {{ lastRun ? `上次 #${lastRun.id} ${runStatusLabel(lastRun.status)}` : '暂无执行记录' }}
        </div>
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
    </div>

    <div v-if="activeBatch" class="batch-banner running">
      <div class="batch-head">
        <div>
          <b>批量爬取中</b>
          <span class="muted batch-id">批次 {{ activeBatch.batchId }}</span>
        </div>
        <span class="mono">{{ batchDone }} / {{ activeBatch.total }}</span>
      </div>
      <el-progress
        :percentage="batchPercent"
        :stroke-width="10"
        :status="batchPercent >= 100 ? 'success' : undefined"
        :show-text="false"
      />
      <div class="batch-counts">
        <span>成功 <b>{{ activeBatch.succeeded }}</b></span>
        <span>失败 <b>{{ activeBatch.failed }}</b></span>
        <span>进行中 <b>{{ activeBatch.running }}</b></span>
        <span>排队 <b>{{ activeBatch.queued }}</b></span>
        <span class="muted">已完成 {{ batchDone }} / {{ activeBatch.total }} 个站点</span>
      </div>
    </div>
    <div v-else-if="lastBatch" class="batch-banner done">
      <span>{{ batchSummary }}</span>
    </div>

    <div class="toolbar">
      <el-button type="primary" :loading="overviewLoading" @click="refreshAll">刷新数据</el-button>
      <div class="spacer" />
      <template v-if="admin">
        <el-button @click="openPushConfig">推送配置</el-button>
        <el-button @click="openSchedule">定时配置</el-button>
        <el-button
          type="primary"
          :disabled="!!activeBatch"
          @click="openBatch"
        >
          批量爬取
        </el-button>
      </template>
    </div>

    <el-tabs v-model="activeTab" class="site-tabs">
      <el-tab-pane label="站点清单" name="sites">
        <div class="toolbar">
          <el-select
            v-model="siteFilters.level"
            clearable
            placeholder="层级"
            style="width: 108px"
            @change="searchSites"
          >
            <el-option v-for="item in levelOptions" :key="item" :label="item" :value="item" />
          </el-select>
          <el-select
            v-model="siteFilters.region"
            clearable
            filterable
            placeholder="地区"
            style="width: 132px"
            @change="searchSites"
          >
            <el-option v-for="item in facets.regions" :key="item" :label="item" :value="item" />
          </el-select>
          <el-select
            v-model="siteFilters.category"
            clearable
            filterable
            placeholder="机构类别"
            style="width: 132px"
            @change="searchSites"
          >
            <el-option
              v-for="item in facets.categories"
              :key="item"
              :label="item"
              :value="item"
            />
          </el-select>
          <el-select
            v-model="siteFilters.enabled"
            clearable
            placeholder="启用状态"
            style="width: 112px"
            @change="searchSites"
          >
            <el-option label="已启用" value="true" />
            <el-option label="已停用" value="false" />
          </el-select>
          <el-select
            v-model="siteFilters.status"
            clearable
            placeholder="抓取状态"
            style="width: 112px"
            @change="searchSites"
          >
            <el-option label="未抓取" value="NEVER" />
            <el-option label="抓取中" value="RUNNING" />
            <el-option label="成功" value="SUCCEEDED" />
            <el-option label="失败" value="FAILED" />
          </el-select>
          <el-input
            v-model="siteFilters.keyword"
            clearable
            placeholder="网站/机构/地址关键词"
            style="width: 200px"
            @keyup.enter="searchSites"
          />
          <el-button type="primary" :loading="sitesLoading" @click="searchSites">查询</el-button>
          <el-button @click="resetSiteFilters">重置</el-button>
        </div>

        <el-table
          v-loading="sitesLoading"
          :data="sites"
          row-key="id"
          class="site-table"
          @selection-change="(rows) => (selectedSites = rows)"
        >
          <el-table-column v-if="admin" type="selection" width="44" />
          <el-table-column label="网站名称" min-width="250">
            <template #default="{ row }">
              <div class="site-name">{{ row.siteName }}</div>
              <div class="sub-line">
                <span>{{ row.institution }}</span>
                <span class="mono"> · {{ row.siteKey }}</span>
                <el-tag
                  v-if="row.channelType === 'MOST_KJJH'"
                  size="small"
                  type="info"
                  effect="plain"
                  class="inline-tag"
                >
                  专用通道
                </el-tag>
              </div>
              <div v-if="row.remark" class="sub-line muted">{{ row.remark }}</div>
              <div v-if="row.publishSince" class="sub-line muted">
                仅抓取 <span class="mono">{{ row.publishSince }}</span> 之后发布的内容
              </div>
            </template>
          </el-table-column>
          <el-table-column label="层级 / 地区" width="128">
            <template #default="{ row }">
              <div class="tag-stack">
                <el-tag size="small" :type="row.level === '国家级' ? 'danger' : row.level === '省级' ? 'warning' : 'info'" effect="plain">
                  {{ row.level }}
                </el-tag>
                <span class="muted">{{ row.region }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="类别" width="96" show-overflow-tooltip>
            <template #default="{ row }">{{ row.category }}</template>
          </el-table-column>
          <el-table-column label="抓取地址" min-width="220">
            <template #default="{ row }">
              <a
                :href="row.crawlUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="source-link url-text"
                :title="row.crawlUrl"
              >
                {{ row.crawlUrl }}
              </a>
            </template>
          </el-table-column>
          <el-table-column label="启用" width="72" align="center">
            <template #default="{ row }">
              <el-switch
                v-if="admin"
                :model-value="row.enabled"
                :loading="!!toggling[row.id]"
                @change="(val) => toggleEnabled(row, val)"
              />
              <el-tag v-else size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">
                {{ row.enabled ? '启用' : '停用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="最近抓取" min-width="188">
            <template #default="{ row }">
              <div class="run-cell">
                <el-tag size="small" :type="statusType(row.lastStatus)" effect="plain">
                  {{ statusLabel(row.lastStatus) }}
                </el-tag>
                <span class="mono muted">{{ dash(row.lastCrawlAt) }}</span>
              </div>
              <div v-if="row.lastStatus === 'SUCCEEDED'" class="sub-line muted">
                本次新增 {{ row.lastNewCount || 0 }} 条
              </div>
              <el-tooltip
                v-if="row.lastError"
                :content="row.lastError"
                placement="top"
                :show-after="200"
              >
                <div class="sub-line danger-text error-line">{{ row.lastError }}</div>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="内容数" width="78" align="right">
            <template #default="{ row }">
              <span class="mono">{{ row.articleCount || 0 }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="176" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="viewSiteArticles(row)">内容</el-button>
              <template v-if="admin">
                <el-button
                  link
                  type="primary"
                  :loading="crawlingId === row.id"
                  :disabled="siteBusy(row)"
                  @click="startSiteCrawl(row)"
                >
                  爬取
                </el-button>
                <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
              </template>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="没有符合条件的站点；可调整筛选条件" />
          </template>
        </el-table>

        <div class="pager">
          <el-pagination
            v-model:current-page="siteQuery.page"
            v-model:page-size="siteQuery.size"
            :total="sitesTotal"
            :page-sizes="[20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            @current-change="loadSites()"
            @size-change="() => { siteQuery.page = 1; loadSites() }"
          />
        </div>
      </el-tab-pane>

      <el-tab-pane label="抓取内容" name="articles">
        <div class="toolbar">
          <el-select
            v-model="articleFilters.siteId"
            clearable
            filterable
            placeholder="全部站点"
            style="width: 210px"
            @change="searchArticles"
          >
            <el-option
              v-for="item in allSiteOptions"
              :key="item.id"
              :label="item.siteName"
              :value="item.id"
            />
          </el-select>
          <el-select
            v-model="articleFilters.region"
            clearable
            filterable
            placeholder="全部地区"
            style="width: 128px"
            @change="searchArticles"
          >
            <el-option
              v-for="item in articleRegionOptions"
              :key="item"
              :label="item"
              :value="item"
            />
          </el-select>
          <el-select
            v-model="articleFilters.aiCategory"
            clearable
            filterable
            placeholder="全部AI分类"
            style="width: 150px"
            @change="searchArticles"
          >
            <el-option
              v-for="item in aiCategoryOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
          <el-input
            v-model="articleFilters.keyword"
            clearable
            placeholder="标题 / 正文 / 分类 / 地区"
            style="width: 190px"
            @keyup.enter="searchArticles"
          />
          <el-input
            v-model="articleFilters.source"
            clearable
            placeholder="来源单位关键词"
            style="width: 150px"
            @keyup.enter="searchArticles"
          />
          <el-date-picker
            v-model="articleDateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            range-separator="至"
            style="width: 230px"
            @change="searchArticles"
          />
          <el-button type="primary" :loading="articlesLoading" @click="searchArticles">查询</el-button>
          <el-button @click="resetArticleFilters">重置</el-button>
          <div class="spacer" />
          <el-button
            type="success"
            plain
            :loading="classifyLoading || classifyStatus.running"
            :disabled="!admin"
            @click="startClassify"
          >
            {{ classifyStatus.running ? 'AI识别中…' : 'AI识别分类' }}
          </el-button>
          <el-button
            type="primary"
            plain
            :loading="pushLoading || pushStatus.running"
            :disabled="!admin || !pushStatus.configured"
            :title="
              pushStatus.configured
                ? ''
                : pushStatus.tokenConfigured === false
                  ? '未配置推送令牌（INLOE_NOTICE_PUSH_TOKEN）'
                  : '未配置推送端点，请先在“推送配置”中维护'
            "
            @click="startPush(false)"
          >
            {{ pushStatus.running ? '推送中…' : '推送资讯' }}
          </el-button>
        </div>

        <div class="classify-strip" :class="{ running: classifyStatus.running }">
          <span class="classify-dot" />
          <span class="classify-text">{{ classifySummary }}</span>
          <div v-if="classifyStatus.running" class="classify-progress">
            <el-progress
              :percentage="classifyPercent"
              :stroke-width="6"
              :show-text="false"
              :status="classifyStatus.failed ? 'warning' : undefined"
            />
            <span class="mono muted">{{ classifyPercent }}%</span>
          </div>
          <span v-if="classifyStatus.error" class="danger-text classify-error" :title="classifyStatus.error">
            {{ classifyStatus.error }}
          </span>
        </div>

        <div class="classify-strip push-strip" :class="{ running: pushStatus.running }">
          <span class="classify-dot" />
          <span class="classify-text">{{ pushSummary }}</span>
          <div v-if="pushStatus.running" class="classify-progress">
            <el-progress
              :percentage="pushPercent"
              :stroke-width="6"
              :show-text="false"
              :status="pushStatus.failed ? 'warning' : undefined"
            />
            <span class="mono muted">{{ pushPercent }}%</span>
          </div>
          <span class="muted push-endpoint">
            启用目标 <span class="mono">{{ enabledPushTargets.length }} / {{ pushTargets.length }}</span>
          </span>
          <el-button
            v-if="admin"
            link
            type="primary"
            size="small"
            @click="openPushConfig"
          >
            推送配置
          </el-button>
          <el-button
            v-if="admin && hasAnyPushed && !pushStatus.running"
            link
            type="primary"
            size="small"
            :loading="pushLoading"
            :disabled="!enabledPushTargets.length || pushStatus.tokenConfigured === false"
            @click="startPush(true)"
          >
            全量重推
          </el-button>
          <span v-if="pushStatus.error" class="danger-text classify-error" :title="pushStatus.error">
            {{ pushStatus.error }}
          </span>
        </div>

        <div v-if="pushTargets.length" class="push-target-list">
          <div
            v-for="t in pushTargets"
            :key="t.targetId"
            class="push-target-row"
            :class="{ running: t.running, disabled: !t.enabled }"
          >
            <div class="push-target-main">
              <div class="push-target-head">
                <span class="push-target-name">{{ t.name }}</span>
                <el-tag size="small" :type="t.enabled ? 'success' : 'info'" effect="plain">
                  {{ t.enabled ? '启用' : '已停用' }}
                </el-tag>
                <span class="muted mono push-target-url" :title="t.endpointUrl">{{ t.endpointUrl }}</span>
              </div>
              <div class="push-target-meta muted">
                <span>{{ targetSummary(t) }}</span>
                <span v-if="targetStatusText(t)"> · {{ targetStatusText(t) }}</span>
              </div>
              <div v-if="t.running" class="classify-progress push-target-progress">
                <el-progress
                  :percentage="targetPercent(t)"
                  :stroke-width="6"
                  :show-text="false"
                  :status="t.failed ? 'warning' : undefined"
                />
                <span class="mono muted">{{ targetPercent(t) }}%</span>
              </div>
              <span v-if="t.error" class="danger-text classify-error" :title="t.error">
                {{ t.error }}
              </span>
            </div>
            <div v-if="admin" class="push-target-actions">
              <el-button
                link
                type="primary"
                size="small"
                :disabled="
                  !t.enabled ||
                  !t.configured ||
                  pushStatus.tokenConfigured === false ||
                  pushStatus.running ||
                  pushLoading
                "
                @click="startPush(false, t)"
              >
                增量推送
              </el-button>
              <el-button
                link
                type="warning"
                size="small"
                :disabled="
                  !t.enabled ||
                  !t.configured ||
                  pushStatus.tokenConfigured === false ||
                  pushStatus.running ||
                  pushLoading
                "
                @click="startPush(true, t)"
              >
                全量重推
              </el-button>
            </div>
          </div>
        </div>

        <el-table
          v-loading="articlesLoading"
          :data="articles"
          row-key="id"
          class="article-table"
          @row-click="openArticle"
        >
          <el-table-column label="发布日期" width="108">
            <template #default="{ row }">
              <span class="mono">{{ dash(row.publishDate) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="标题" min-width="280">
            <template #default="{ row }">
              <div class="title-cell">
                <span class="article-title">{{ row.title }}</span>
                <el-tag v-if="row.external" size="small" type="warning" effect="plain">{{ externalLabel(row.url) }}</el-tag>
              </div>
              <div v-if="row.excerpt" class="excerpt">{{ row.excerpt }}</div>
            </template>
          </el-table-column>
          <el-table-column label="地区" width="96" show-overflow-tooltip>
            <template #default="{ row }">
              <span>{{ dash(row.region) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="AI分类" width="170">
            <template #default="{ row }">
              <div v-if="row.aiCategory" class="tag-list">
                <el-tag
                  v-for="label in categoryList(row.aiCategory)"
                  :key="label"
                  size="small"
                  effect="plain"
                >
                  {{ label }}
                </el-tag>
              </div>
              <el-tag v-else-if="row.aiClassifiedAt" size="small" type="info" effect="plain">未命中</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">待识别</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="所属站点" width="190" show-overflow-tooltip>
            <template #default="{ row }">{{ row.siteName }}</template>
          </el-table-column>
          <el-table-column label="来源" width="130" show-overflow-tooltip>
            <template #default="{ row }">{{ dash(row.source) }}</template>
          </el-table-column>
          <el-table-column label="字数" width="72" align="right">
            <template #default="{ row }">
              {{ row.contentLength ? Number(row.contentLength).toLocaleString() : '—' }}
            </template>
          </el-table-column>
          <el-table-column label="最近抓取" width="150">
            <template #default="{ row }">
              <span class="mono muted">{{ dash(row.lastCrawledAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="" width="106" align="right">
            <template #default="{ row }">
              <el-button link type="primary" @click.stop="openArticle(row)">查看</el-button>
              <el-button v-if="admin" link type="primary" @click.stop="openArticle(row, true)">编辑</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="暂无抓取内容；管理员可先爬取站点" />
          </template>
        </el-table>

        <div class="pager">
          <el-pagination
            v-model:current-page="articleQuery.page"
            v-model:page-size="articleQuery.size"
            :total="articlesTotal"
            :page-sizes="[20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            @current-change="loadArticles()"
            @size-change="() => { articleQuery.page = 1; loadArticles() }"
          />
        </div>
      </el-tab-pane>

      <el-tab-pane label="执行记录" name="runs">
        <div class="toolbar">
          <el-select
            v-model="runStatusFilter"
            clearable
            placeholder="全部状态"
            style="width: 130px"
            @change="loadRuns()"
          >
            <el-option label="排队中" value="QUEUED" />
            <el-option label="运行中" value="RUNNING" />
            <el-option label="成功" value="SUCCEEDED" />
            <el-option label="失败" value="FAILED" />
          </el-select>
          <span class="muted">最近 50 条执行记录，运行中每 3 秒自动刷新</span>
          <div class="spacer" />
          <el-button size="small" :loading="runsLoading" @click="loadRuns()">刷新记录</el-button>
        </div>

        <el-table v-loading="runsLoading" :data="runs" row-key="id">
          <el-table-column label="#" width="64">
            <template #default="{ row }"><span class="mono">#{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="批次" width="154" show-overflow-tooltip>
            <template #default="{ row }">
              <span class="mono">{{ dash(row.batchId) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="站点" min-width="200">
            <template #default="{ row }">
              <div class="site-name">{{ row.siteName }}</div>
              <div class="sub-line muted">{{ row.region }} · {{ row.category }}</div>
            </template>
          </el-table-column>
          <el-table-column label="触发" width="68">
            <template #default="{ row }">{{ runTriggerLabel(row.triggerType) }}</template>
          </el-table-column>
          <el-table-column label="模式" width="68">
            <template #default="{ row }">{{ runModeLabel(row.mode) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="88">
            <template #default="{ row }">
              <el-tag size="small" :type="statusType(row.status)" effect="plain">
                {{ runStatusLabel(row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="抓取结果" min-width="240" show-overflow-tooltip>
            <template #default="{ row }">{{ runStats(row) }}</template>
          </el-table-column>
          <el-table-column label="操作人" width="104" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono">{{ dash(row.operator) }}</span></template>
          </el-table-column>
          <el-table-column label="时间" width="190">
            <template #default="{ row }">
              <div class="time-cell">
                <span class="mono">{{ dash(row.startedAt || row.createdAt) }}</span>
                <span class="mono muted">→ {{ row.finishedAt || '进行中' }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="失败原因" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.errorMessage" class="danger-text">{{ row.errorMessage }}</span>
              <span v-else class="muted">—</span>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="暂无执行记录；管理员可点击“批量爬取”或站点行内“爬取”" />
          </template>
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </div>

  <el-dialog
    v-model="editDialog"
    title="维护站点抓取配置"
    width="580px"
    :close-on-click-modal="false"
  >
    <div class="edit-form">
      <div class="form-row">
        <div class="form-label">网站名称</div>
        <el-input v-model="editForm.siteName" maxlength="200" show-word-limit />
      </div>
      <div class="form-row">
        <div class="form-label">抓取地址（列表页 URL，http/https）</div>
        <el-input
          v-model="editForm.crawlUrl"
          maxlength="768"
          clearable
          class="mono"
          placeholder="https://example.gov.cn/tzgg/"
        />
        <div class="muted">
          填写包含通知公告列表的栏目页；若页面为 JS 动态渲染或栏目改版，可在此更换地址或先停用该站点。
        </div>
      </div>
      <div class="edit-grid">
        <div class="form-row">
          <div class="form-label">解析通道</div>
          <el-select v-model="editForm.channelType" style="width: 100%">
            <el-option label="通用解析（列表页 + 详情页）" value="GENERIC" />
            <el-option label="科技部专用通道（MOST_KJJH）" value="MOST_KJJH" />
          </el-select>
        </div>
        <div class="form-row">
          <div class="form-label">单次抓取条数上限</div>
          <el-input-number v-model="editForm.maxItems" :min="1" :max="50" style="width: 100%" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-label">只抓取该日期及以后发布的公告</div>
        <el-date-picker
          v-model="editForm.publishSince"
          type="date"
          value-format="YYYY-MM-DD"
          :placeholder="`留空默认 ${defaultPublishSince}`"
          clearable
          style="width: 100%"
        />
        <div class="muted">
          留空默认最近一次 10 月 1 日（当前为 {{ defaultPublishSince }}）；早于该日期的公告不会入库，重新爬取时也会清理该站点更早的历史内容。
        </div>
      </div>
      <div class="form-row">
        <div class="form-label">启用状态</div>
        <div class="switch-row">
          <el-switch v-model="editForm.enabled" />
          <span class="muted">
            {{ editForm.enabled ? '参与定时任务与批量爬取' : '停用后不再被定时/批量任务抓取，仍可手动单站爬取' }}
          </span>
        </div>
      </div>
    </div>
    <template #footer>
      <el-button @click="editDialog = false">取消</el-button>
      <el-button type="primary" :loading="editSaving" @click="saveEdit">保存配置</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="batchDialog"
    title="批量爬取公开公示网站"
    width="540px"
    :close-on-click-modal="false"
  >
    <div class="schedule-form">
      <div class="form-row">
        <div class="form-label">爬取范围</div>
        <el-radio-group v-model="batchForm.scope" class="scope-group">
          <el-radio label="all">全部已启用站点（{{ enabledSiteCount }} 个）</el-radio>
          <el-radio label="selected" :disabled="!selectedSites.length">
            仅勾选的站点（{{ selectedSites.length }} 个）
          </el-radio>
        </el-radio-group>
        <div class="muted">
          正在单独爬取的站点会自动跳过；同一时刻只允许一个批量任务，预计全部完成后可在“执行记录”查看结果。
        </div>
      </div>
      <div class="form-row">
        <div class="form-label">爬取模式</div>
        <el-radio-group v-model="batchForm.mode">
          <el-radio label="incremental">增量爬取（已有内容只更新元信息）</el-radio>
          <el-radio label="full">全量爬取（重抓全部详情，较慢）</el-radio>
        </el-radio-group>
      </div>
      <div class="form-row">
        <div class="form-label">本次发布时间下限（可选）</div>
        <el-date-picker
          v-model="batchForm.publishSince"
          type="date"
          value-format="YYYY-MM-DD"
          :placeholder="`留空按各站点配置（默认 ${defaultPublishSince}）`"
          clearable
          style="width: 100%"
        />
        <div class="muted">
          只抓取该日期及以后发布的公告；留空时按各站点单独配置执行，站点未配置则默认最近一次 10 月 1 日。
        </div>
      </div>
    </div>
    <template #footer>
      <el-button @click="batchDialog = false">取消</el-button>
      <el-button type="primary" :loading="batchSubmitting" @click="submitBatch">
        开始爬取
      </el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="pushConfigDialog"
    title="推送目标配置"
    width="780px"
    :close-on-click-modal="false"
  >
    <div v-loading="pushConfigLoading" class="schedule-form">
      <div class="next-run">
        <span class="meta-label">推送令牌</span>
        <el-tag
          size="small"
          :type="pushConfigMeta.tokenConfigured ? 'success' : 'danger'"
          effect="plain"
        >
          {{ pushConfigMeta.tokenConfigured ? '已配置（INLOE_NOTICE_PUSH_TOKEN）' : '未配置' }}
        </el-tag>
        <span class="muted">
          令牌为敏感凭据，仅从服务端环境变量注入、由所有推送目标共用，不在页面展示或修改。
        </span>
      </div>
      <div class="push-config-toolbar">
        <div class="muted">
          每个目标独立记录增量指纹，按“文章 + AI分类标签”跳过已成功且内容未变化的记录；只填
          <span class="mono">http://主机:端口</span> 时会自动补全
          <span class="mono">/api/admin/documents/bulk</span>。保存后立即生效，无需重启服务。
        </div>
        <el-button type="primary" plain size="small" :disabled="targetFormVisible" @click="startCreateTarget">
          新增目标
        </el-button>
      </div>
      <el-table :data="configTargets" size="small" class="push-target-table">
        <el-table-column label="目标名称" min-width="120">
          <template #default="{ row }">
            <span>{{ row.name }}</span>
            <el-tag
              v-if="row.source === 'ENVIRONMENT'"
              size="small"
              type="warning"
              effect="plain"
              class="push-env-tag"
            >
              环境变量默认
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="端点地址（PUT documents/bulk）" min-width="250">
          <template #default="{ row }">
            <span class="mono push-target-url" :title="row.endpointUrl">{{ row.endpointUrl }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="84">
          <template #default="{ row }">
            <el-tag size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">
              {{ row.enabled ? '启用' : '已停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="最近修改" width="160">
          <template #default="{ row }">
            <span class="muted">{{ dash(row.updatedAt) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="startEditTarget(row)">编辑</el-button>
            <el-button link type="primary" size="small" @click="toggleTarget(row)">
              {{ row.enabled ? '停用' : '启用' }}
            </el-button>
            <el-button
              v-if="configTargets.length > 1"
              link
              type="danger"
              size="small"
              @click="removeTarget(row)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="targetFormVisible" class="push-target-form">
        <div class="push-target-form-title">
          {{ targetForm.id ? '编辑推送目标' : '新增推送目标' }}
        </div>
        <div class="form-row">
          <div class="form-label">目标名称</div>
          <el-input
            v-model="targetForm.name"
            maxlength="128"
            clearable
            placeholder="例如：集团门户文档库"
          />
        </div>
        <div class="form-row">
          <div class="form-label">推送端点（PUT documents/bulk）</div>
          <el-input
            v-model="targetForm.endpointUrl"
            maxlength="512"
            clearable
            class="mono"
            placeholder="http://192.168.1.252:3000/api/admin/documents/bulk"
            @keyup.enter="saveTarget"
          />
        </div>
        <div class="form-row switch-row">
          <div class="form-label">参与全部推送</div>
          <el-switch v-model="targetForm.enabled" />
          <span class="muted">停用后不参与“推送资讯 / 全量重推”，仍可单独管理</span>
        </div>
        <div class="push-target-form-actions">
          <el-button size="small" @click="cancelTargetForm">取消</el-button>
          <el-button size="small" type="primary" :loading="targetSaving" @click="saveTarget">
            {{ targetForm.id ? '保存修改' : '新增目标' }}
          </el-button>
        </div>
      </div>
    </div>
    <template #footer>
      <el-button @click="pushConfigDialog = false">关闭</el-button>
    </template>
  </el-dialog>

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
            {{ scheduleForm.enabled ? '按 Cron 自动增量爬取全部已启用站点并入库' : '停用后不再自动爬取，仍可手动触发' }}
          </span>
        </div>
      </div>
      <div class="form-row">
        <div class="form-label">Cron 表达式（6 位：秒 分 时 日 月 周，Asia/Shanghai）</div>
        <el-input
          v-model="scheduleForm.cron"
          placeholder="0 30 8 * * *"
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
          默认 <span class="mono">0 30 8 * * *</span> 表示每天 08:30 自动批量增量爬取；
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

  <el-drawer
    v-model="drawerVisible"
    title="抓取内容详情"
    size="620px"
    destroy-on-close
    @closed="cancelEditArticleCategory"
  >
    <div v-loading="detailLoading" class="drawer-body">
      <template v-if="detail">
        <div class="detail-head">
          <h3>{{ detail.title }}</h3>
          <el-tag v-if="detail.external" size="small" type="warning" effect="plain">{{ externalLabel(detail.url) }}</el-tag>
        </div>
        <div class="meta-grid">
          <div>
            <span class="meta-label">所属站点</span>
            <span>{{ dash(detail.siteName) }}</span>
          </div>
          <div>
            <span class="meta-label">机构 / 地区</span>
            <span>{{ dash(detail.institution) }} · {{ dash(detail.region) }}</span>
          </div>
          <div class="wide">
            <div class="classification-head">
              <span class="meta-label">AI 分类</span>
              <div v-if="admin && !categoryEditVisible" class="classification-actions">
                <el-button link type="primary" size="small" @click="startEditArticleCategory">
                  编辑分类
                </el-button>
                <el-button
                  link
                  type="primary"
                  size="small"
                  :loading="pushLoading || pushStatus.running"
                  :disabled="!canPushArticle"
                  :title="pushDisabledReason"
                  @click="pushCurrentArticle"
                >
                  推送本文
                </el-button>
              </div>
            </div>
            <template v-if="categoryEditVisible">
              <el-select
                v-model="editedCategories"
                multiple
                filterable
                collapse-tags
                collapse-tags-tooltip
                placeholder="选择 AI 分类（可多选）"
                class="category-edit-select"
              >
                <el-option
                  v-for="item in aiCategoryEditOptions"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
              <div class="category-edit-actions">
                <el-button size="small" :disabled="categorySaving" @click="cancelEditArticleCategory">取消</el-button>
                <el-button size="small" type="primary" :loading="categorySaving" @click="saveArticleCategory(false)">
                  保存
                </el-button>
                <el-button
                  size="small"
                  type="primary"
                  plain
                  :loading="categorySaving"
                  :disabled="!canPushArticle"
                  :title="pushDisabledReason"
                  @click="saveArticleCategory(true)"
                >
                  保存并推送
                </el-button>
                <span class="muted category-edit-tip">修改后同步用于筛选、MCP 查询与资讯推送</span>
              </div>
            </template>
            <template v-else>
              <span v-if="detail.aiCategory" class="tag-list">
                <el-tag
                  v-for="label in categoryList(detail.aiCategory)"
                  :key="label"
                  size="small"
                  effect="plain"
                >
                  {{ label }}
                </el-tag>
              </span>
              <el-tag v-else-if="detail.aiClassifiedAt" size="small" type="info" effect="plain">未命中分类</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">待识别</el-tag>
              <span v-if="detail.aiClassifiedAt" class="muted classify-time">
                分类更新于 {{ detail.aiClassifiedAt }}
              </span>
            </template>
          </div>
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
          :title="isAttachmentUrl(detail.url)
            ? '该内容为附件或文件链接，仅抓取了列表元信息，没有正文；请点击原文链接查看。'
            : '该内容为外部链接，仅抓取了列表元信息，没有正文；请点击原文链接查看。'"
        />
        <template v-else>
          <el-alert
            v-if="!detail.content"
            type="info"
            :closable="false"
            show-icon
            title="该内容暂未抓取到正文；可在站点清单中对站点执行“全量爬取”重试。"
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

.batch-banner {
  border: 1px solid #eef0f3;
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  background: #f9fafb;
  font-size: 13px;
  color: var(--ink2);
}

.batch-banner.running {
  border-color: #f3d19e;
  background: #fdf6ec;
}

.batch-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  color: var(--ink);
}

.batch-id {
  margin-left: 10px;
  font-size: 12px;
}

.batch-counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  margin-top: 8px;
  font-size: 12.5px;
}

.batch-counts b {
  color: var(--ink);
  font-weight: 600;
}

.site-tabs {
  margin-top: 4px;
}

.site-table :deep(.el-table__row),
.article-table :deep(.el-table__row) {
  cursor: default;
}

.article-table :deep(.el-table__row) {
  cursor: pointer;
}

.site-name {
  font-weight: 500;
  color: var(--ink);
  line-height: 1.45;
}

.article-title {
  font-weight: 500;
  color: var(--ink);
}

.sub-line {
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink2);
  line-height: 1.45;
}

.sub-line.muted {
  color: var(--ink3);
}

.error-line {
  max-width: 210px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.inline-tag {
  margin-left: 4px;
}

.tag-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  font-size: 12px;
}

.url-text {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.run-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.title-cell {
  display: flex;
  align-items: center;
  gap: 8px;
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

.edit-form,
.schedule-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.edit-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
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

.scope-group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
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

.time-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.45;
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

.classify-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin-bottom: 12px;
  border: 1px solid #eef0f3;
  border-radius: 10px;
  background: #f9fafb;
  font-size: 12.5px;
  color: #4b5563;
  flex-wrap: wrap;
}

.classify-strip.running {
  border-color: #b7ebc6;
  background: #f0fdf4;
}

.push-strip.running {
  border-color: #bfdbfe;
  background: #eff6ff;
}

.push-endpoint {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.push-target-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.push-target-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid #eef0f3;
  border-radius: 10px;
  background: #fff;
}

.push-target-row.running {
  border-color: #bfdbfe;
  background: #f8fbff;
}

.push-target-row.disabled {
  background: #f9fafb;
  opacity: 0.78;
}

.push-target-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.push-target-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.push-target-name {
  font-weight: 600;
  font-size: 13px;
  color: #1f2937;
}

.push-target-url {
  max-width: 380px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.push-target-meta {
  font-size: 12px;
  line-height: 1.5;
}

.push-target-progress {
  max-width: 360px;
}

.push-target-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.push-config-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.push-target-table {
  margin-bottom: 12px;
}

.push-env-tag {
  margin-left: 6px;
}

.push-target-form {
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  padding: 12px;
  background: #f9fafb;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.push-target-form-title {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
}

.push-target-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.push-strip.running .classify-dot {
  background: #3b82f6;
  box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.16);
}

.classify-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #9ca3af;
  flex-shrink: 0;
}

.classify-strip.running .classify-dot {
  background: #22c55e;
  box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.16);
}

.classify-text {
  line-height: 1.5;
}

.classify-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 180px;
  flex: 1;
  max-width: 320px;
}

.classify-progress .el-progress {
  flex: 1;
}

.classify-error {
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.classify-time {
  margin-left: 8px;
  font-size: 12px;
}

.classification-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.classification-head .meta-label {
  margin-bottom: 0;
}

.classification-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.category-edit-select {
  width: 100%;
  margin-top: 6px;
}

.category-edit-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.category-edit-actions .el-button {
  margin-left: 0;
}

.category-edit-tip {
  font-size: 12px;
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

  .meta-grid,
  .edit-grid {
    grid-template-columns: 1fr;
  }
}
</style>
