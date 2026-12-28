<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  approveTask,
  cancelTask,
  canRunTask,
  createTask,
  deleteApp,
  deployApp,
  getApp,
  getAppLogs,
  getTask,
  isAdmin,
  listApps,
  listDigitalEmployees,
  restartApp,
  rollbackApp,
  saveAppAccess,
  setAppBindings,
  stopApp,
} from '../api'
import { loadUser, state as session } from '../store'

const AGENT_PROFILE = 'inloe-app-builder'
const ACTIVE_STATES = new Set(['CREATED', 'AUTHORIZED', 'QUEUED', 'RUNNING', 'WAITING_APPROVAL'])
const TERMINAL_STATES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMEOUT'])
const MAX_POLL_MS = 20 * 60 * 1000
const POLL_INTERVAL_MS = 1200

const ROLE_OPTIONS = [
  { value: 'ADMIN', label: '管理员' },
  { value: 'APPROVER', label: '审批人' },
  { value: 'ANALYST', label: '分析员' },
  { value: 'SUBMITTER', label: '提交人' },
]

const STATUS_META = {
  DRAFT: { label: '草稿', type: 'info' },
  RUNNING: { label: '运行中', type: 'success' },
  STOPPED: { label: '已停止', type: 'warning' },
  FAILED: { label: '部署失败', type: 'danger' },
  MISSING: { label: '运行时缺失', type: 'danger' },
  DEPLOYING: { label: '部署中', type: 'warning' },
}

const TOOL_LABELS = {
  inloe_app_spec_save: '保存应用规格',
  inloe_app_files_write: '写入应用文件',
  inloe_app_preview: '生成预览',
  inloe_app_deploy: '部署应用到容器',
  inloe_app_access_set: '修改访问权限',
  inloe_app_rollback: '回滚应用版本',
  inloe_app_stop: '停止应用',
  inloe_app_restart: '启动应用',
  inloe_app_delete: '删除应用',
  inloe_app_list: '查询应用列表',
  inloe_app_status: '查询应用状态',
  inloe_result_submit: '提交交付结果',
}

const DEMO_PROMPTS = [
  '做一个供应商满意度调研表单，提交后可在本地查看统计结果，授权登录后访问',
  '做一个设备巡检台账应用，支持新增、筛选、状态标记和导出 CSV，免登录公开访问',
  '做一个项目周报看板，用可视化展示各项目进度和风险',
]

const runner = computed(() => canRunTask(session.user))
const admin = computed(() => isAdmin(session.user))

// ---------- 应用目录 ----------

const apps = ref([])
const appsLoading = ref(false)
const appKeyword = ref('')
const appsError = ref('')
const selectedId = ref(null)

const filteredApps = computed(() => {
  const keyword = appKeyword.value.trim().toLowerCase()
  if (!keyword) return apps.value
  return apps.value.filter((app) =>
    [app.name, app.slug, app.description].some((value) => String(value || '').toLowerCase().includes(keyword)),
  )
})

const stats = computed(() => ({
  total: apps.value.length,
  running: apps.value.filter((app) => app.status === 'RUNNING').length,
  publicCount: apps.value.filter((app) => app.accessMode === 'PUBLIC').length,
}))

async function loadApps() {
  appsLoading.value = true
  appsError.value = ''
  try {
    const data = await listApps()
    apps.value = Array.isArray(data?.items) ? data.items : []
    if (selectedId.value && !apps.value.some((app) => app.id === selectedId.value)) {
      selectedId.value = null
      detail.value = null
    }
  } catch (error) {
    appsError.value = friendlyError(error)
  } finally {
    appsLoading.value = false
  }
}

// ---------- 应用详情 ----------

const detail = ref(null)
const detailLoading = ref(false)
const detailError = ref('')
const selectedApp = computed(() => detail.value || apps.value.find((app) => app.id === selectedId.value) || null)

async function loadDetail(appId, silent = false) {
  if (!appId) return
  if (!silent) detailLoading.value = true
  detailError.value = ''
  try {
    const data = await getApp(appId)
    if (selectedId.value === appId) detail.value = data
  } catch (error) {
    if (!silent) detailError.value = friendlyError(error)
  } finally {
    if (!silent) detailLoading.value = false
  }
}

async function selectApp(app) {
  selectedId.value = app.id
  await loadDetail(app.id)
}

async function refreshAll() {
  await loadApps()
  if (selectedId.value) await loadDetail(selectedId.value, true)
}

// ---------- 对话与任务 ----------

const input = ref('')
const messages = ref([])
const contextApp = ref(null)
const task = ref(null)
const taskError = ref('')
const submitting = ref(false)
const canceling = ref(false)
const approvingId = ref('')
const composerRef = ref(null)
let pollTimer = null
let pollStartedAt = 0
let completionHandledFor = null

const isActive = computed(() => ACTIVE_STATES.has(task.value?.state))
const pendingApprovals = computed(() =>
  (task.value?.approvals || []).filter((item) => !item.resolved && item.approvalId),
)

const latestEventText = computed(() => {
  const events = task.value?.events || []
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.label) return event.detail ? `${event.label}：${event.detail}` : event.label
    if (event?.type) return describeEvent(event)
  }
  if (task.value?.state === 'WAITING_APPROVAL') return '等待你确认部署或权限变更操作'
  if (isActive.value) return '应用工坊工程师正在执行…'
  return ''
})

const recentEvents = computed(() => {
  const events = task.value?.events || []
  return events.slice(-8).map((event) => ({
    key: `${event.seq ?? event.eventId ?? Math.random()}`,
    label: event.label || describeEvent(event) || event.type,
    detail: event.detail || '',
    at: event.at,
  }))
})

function describeEvent(event) {
  if (!event) return ''
  if (event.type === 'TASK_STATE_CHANGED') {
    if (event.payload?.to === 'RUNNING') return '数字员工已开始执行…'
    return ''
  }
  if (event.type === 'TOOL_CALL_STARTED') {
    const name = TOOL_LABELS[event.payload?.toolName] || event.payload?.toolName || ''
    return name ? `正在${name}…` : '正在调用工具…'
  }
  if (event.type === 'TOOL_CALL_ENDED') {
    const name = TOOL_LABELS[event.payload?.toolName] || event.payload?.toolName || ''
    return `${name || '工具'}${event.payload?.ok === false ? '失败' : '完成'}`
  }
  if (event.type === 'ERROR_RAISED') return event.payload?.message || event.payload?.code || '任务执行异常'
  return ''
}

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function startPolling(taskId) {
  stopPolling()
  pollStartedAt = Date.now()
  const tick = async () => {
    if (!task.value || task.value.taskId !== taskId) return
    try {
      const snapshot = await getTask(taskId)
      if (!task.value || task.value.taskId !== taskId) return
      task.value = snapshot
      taskError.value = ''
      if (TERMINAL_STATES.has(snapshot.state)) {
        stopPolling()
        await handleTerminal(snapshot)
        return
      }
    } catch (error) {
      if (error?.status !== 404) taskError.value = friendlyError(error)
    }
    if (Date.now() - pollStartedAt > MAX_POLL_MS) {
      stopPolling()
      taskError.value = '执行时间较长，已暂停轮询；可稍后刷新应用列表查看结果。'
      return
    }
    if (task.value && task.value.taskId === taskId) {
      pollTimer = setTimeout(tick, POLL_INTERVAL_MS)
    }
  }
  tick()
}

function extractEnvelope(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const nested =
    raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result) ? raw.result : raw
  if (nested.data && typeof nested.data === 'object' && !Array.isArray(nested.data)) return nested
  if (typeof nested.summary === 'string') return { ...nested, data: nested }
  return nested
}

function stringList(value) {
  if (!Array.isArray(value)) return value ? [String(value)] : []
  return value
    .map((item) => (typeof item === 'string' ? item : item?.message || JSON.stringify(item)))
    .filter(Boolean)
}

function pushAssistant(content, extra = {}) {
  messages.value.push({
    id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content,
    ...extra,
  })
}

async function handleTerminal(snapshot) {
  if (completionHandledFor === snapshot.taskId) return
  completionHandledFor = snapshot.taskId
  if (snapshot.state === 'COMPLETED') {
    const envelope = extractEnvelope(snapshot.result)
    const data = envelope?.data || {}
    const summary =
      (typeof data.summary === 'string' && data.summary) ||
      '应用工坊任务已完成，请在右侧查看应用详情。'
    pushAssistant(summary, {
      status: envelope?.status || 'ok',
      data,
      issues: stringList(envelope?.issues),
    })
    await loadApps()
    if (data.appId) {
      const appId = Number(data.appId)
      if (Number.isFinite(appId)) {
        selectedId.value = appId
        await loadDetail(appId, true)
      }
    } else if (selectedId.value) {
      await loadDetail(selectedId.value, true)
    }
    ElMessage.success('应用工坊任务已完成')
  } else if (snapshot.state === 'FAILED' || snapshot.state === 'TIMEOUT') {
    pushAssistant(`任务未完成${snapshot.errorCode ? `（${snapshot.errorCode}）` : ''}，请查看上面的执行事件或调整描述后重试。`)
    ElMessage.error('应用工坊任务执行失败')
  } else if (snapshot.state === 'CANCELLED') {
    pushAssistant('任务已取消。')
  }
}

function newRequestId() {
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function historyFromMessages() {
  return messages.value
    .filter((message) => message.content)
    .slice(-16)
    .map((message) => ({
      role: message.role,
      content: String(message.content).slice(0, 4000),
    }))
}

async function submitTask() {
  const text = input.value.trim()
  if (!text) {
    ElMessage.warning('请描述你想创建或修改的应用')
    return
  }
  if (!runner.value) {
    ElMessage.warning('当前账号为只读角色，仅提交人/管理员可发起应用工坊任务')
    return
  }
  if (!session.user) return
  const history = historyFromMessages()
  const app = contextApp.value
  const requirements = app
    ? `[当前应用 appId=${app.id}, slug=${app.slug}] ${text}`
    : text
  submitting.value = true
  taskError.value = ''
  stopPolling()
  completionHandledFor = null
  messages.value.push({
    id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    role: 'user',
    content: app ? `（修改应用「${app.name}」）${text}` : text,
  })
  input.value = ''
  task.value = null
  try {
    const user = session.user
    const created = await createTask({
      tenantId: user.tenantId,
      taskType: AGENT_PROFILE,
      agentProfile: AGENT_PROFILE,
      clientRequestId: newRequestId(),
      input: {
        requirements: requirements.slice(0, 20000),
        history,
        pageContext: { key: 'app-workshop', label: '应用工坊' },
      },
      context: { approvalRequired: true },
    })
    task.value = {
      taskId: created.taskId,
      state: created.state || 'QUEUED',
      result: null,
      events: [],
      approvals: [],
    }
    startPolling(created.taskId)
  } catch (error) {
    taskError.value = friendlyError(error)
    ElMessage.error(taskError.value)
  } finally {
    submitting.value = false
  }
}

async function cancelCurrentTask() {
  if (!task.value?.taskId || canceling.value) return
  canceling.value = true
  try {
    await cancelTask(task.value.taskId)
    ElMessage.success('已请求取消任务')
    const snapshot = await getTask(task.value.taskId)
    if (task.value?.taskId === snapshot.taskId) {
      task.value = snapshot
      if (TERMINAL_STATES.has(snapshot.state)) {
        stopPolling()
        await handleTerminal(snapshot)
      }
    }
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    canceling.value = false
  }
}

async function resolveApproval(approval, decision) {
  if (!task.value?.taskId || approvingId.value) return
  if (decision === 'reject') {
    try {
      await ElMessageBox.confirm('确认拒绝这次操作？拒绝后数字员工不会执行该操作。', '拒绝审批', {
        type: 'warning',
        confirmButtonText: '拒绝',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
  }
  approvingId.value = `${approval.approvalId}-${decision}`
  try {
    await approveTask(task.value.taskId, {
      approvalId: approval.approvalId,
      decision,
      reason: decision === 'approve' ? '用户在应用工坊确认' : '用户在应用工坊拒绝',
    })
    ElMessage.success(decision === 'approve' ? '已通过，继续执行' : '已拒绝该操作')
    const snapshot = await getTask(task.value.taskId)
    if (task.value?.taskId === snapshot.taskId) {
      task.value = snapshot
      if (!TERMINAL_STATES.has(snapshot.state) && !pollTimer) startPolling(snapshot.taskId)
    }
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    approvingId.value = ''
  }
}

function usePrompt(prompt) {
  input.value = prompt
  focusComposer()
}

function focusComposer() {
  nextTick(() => {
    const el = composerRef.value?.textarea || composerRef.value?.$el?.querySelector?.('textarea')
    el?.focus?.()
  })
}

function startNewApp() {
  selectedId.value = null
  detail.value = null
  contextApp.value = null
  messages.value = []
  task.value = null
  taskError.value = ''
  completionHandledFor = null
  stopPolling()
  focusComposer()
}

function continueModify(app) {
  if (!app) return
  contextApp.value = app
  focusComposer()
  ElMessage.info(`正在基于应用「${app.name}」继续修改，请在对话框描述改动`)
}

function clearContextApp() {
  contextApp.value = null
}

function openApp(app) {
  if (!app || app.deployedVersion == null) {
    ElMessage.warning('应用尚未部署，暂无可访问地址')
    return
  }
  window.open(app.url || `/apps/${app.slug}/`, '_blank', 'noopener')
}

async function copyUrl(app) {
  const url = `${window.location.origin}${app.url || `/apps/${app.slug}/`}`
  try {
    await navigator.clipboard.writeText(url)
    ElMessage.success('访问地址已复制')
  } catch {
    ElMessage.info(url)
  }
}

// ---------- 手动生命周期操作 ----------

const busyAction = ref('')

async function deploySelected() {
  const app = selectedApp.value
  if (!app || busyAction.value) return
  try {
    await ElMessageBox.confirm(
      `确认部署「${app.name}」当前版本 v${app.currentVersion}（${accessText(app)}）到容器？`,
      '部署应用',
      { type: 'warning', confirmButtonText: '部署', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  busyAction.value = 'deploy'
  try {
    const data = await deployApp(app.id, {})
    detail.value = data
    await loadApps()
    ElMessage.success('部署成功，应用已可访问')
  } catch (error) {
    ElMessage.error(friendlyError(error))
    await loadDetail(app.id, true)
  } finally {
    busyAction.value = ''
  }
}

async function stopSelected() {
  const app = selectedApp.value
  if (!app || busyAction.value) return
  try {
    await ElMessageBox.confirm(`确认停止「${app.name}」？停止后访问地址暂不可用，可随时重新启动。`, '停止应用', {
      type: 'warning',
      confirmButtonText: '停止',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  busyAction.value = 'stop'
  try {
    detail.value = await stopApp(app.id)
    await loadApps()
    ElMessage.success('应用已停止')
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    busyAction.value = ''
  }
}

async function restartSelected() {
  const app = selectedApp.value
  if (!app || busyAction.value) return
  busyAction.value = 'restart'
  try {
    detail.value = await restartApp(app.id)
    await loadApps()
    ElMessage.success('应用已启动')
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    busyAction.value = ''
  }
}

async function rollbackTo(version) {
  const app = selectedApp.value
  if (!app || busyAction.value) return
  try {
    await ElMessageBox.confirm(`确认将「${app.name}」回滚到 v${version.version}？当前运行版本将被替换。`, '回滚版本', {
      type: 'warning',
      confirmButtonText: '回滚',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  busyAction.value = `rollback-${version.version}`
  try {
    detail.value = await rollbackApp(app.id, version.version)
    await loadApps()
    ElMessage.success(`已回滚到 v${version.version}`)
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    busyAction.value = ''
  }
}

async function deleteSelected() {
  const app = selectedApp.value
  if (!app || busyAction.value) return
  try {
    await ElMessageBox.confirm(`确认删除应用「${app.name}」？应用容器与所有版本记录都会被移除，操作不可恢复。`, '删除应用', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      confirmButtonClass: 'el-button--danger',
    })
  } catch {
    return
  }
  busyAction.value = 'delete'
  try {
    await deleteApp(app.id)
    if (contextApp.value?.id === app.id) contextApp.value = null
    selectedId.value = null
    detail.value = null
    await loadApps()
    ElMessage.success('应用已删除')
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    busyAction.value = ''
  }
}

// ---------- 预览 ----------

const previewVisible = ref(false)
const previewFrameKey = ref(0)

function openPreview(app) {
  const target = app || selectedApp.value
  if (!target) return
  if (!target.currentVersion) {
    ElMessage.warning('应用尚未生成可预览版本')
    return
  }
  previewFrameKey.value += 1
  previewVisible.value = true
}

const previewSrc = computed(() => {
  const app = selectedApp.value
  return app ? `/api/apps/${app.id}/preview/index.html?v=${previewFrameKey.value}` : 'about:blank'
})

// ---------- 访问权限 ----------

const accessVisible = ref(false)
const accessSaving = ref(false)
const accessForm = reactive({ accessMode: 'AUTH', roles: [], usersText: '' })

function openAccess() {
  const app = selectedApp.value
  if (!app) return
  accessForm.accessMode = app.accessMode || 'AUTH'
  accessForm.roles = Array.isArray(app.accessRoles) ? [...app.accessRoles] : []
  accessForm.usersText = Array.isArray(app.accessUsers) ? app.accessUsers.join('\n') : ''
  accessVisible.value = true
}

function parseUsers(text) {
  return [...new Set(String(text || '').split(/[\s,;，；]+/).map((item) => item.trim()).filter(Boolean))]
}

async function saveAccess() {
  const app = selectedApp.value
  if (!app || accessSaving.value) return
  if (accessForm.accessMode === 'AUTH' && accessForm.roles.length === 0 && parseUsers(accessForm.usersText).length === 0) {
    ElMessage.warning('授权登录访问至少选择角色或填写授权用户；如需任何人访问请改为免登录公开')
    return
  }
  accessSaving.value = true
  try {
    const auth = accessForm.accessMode === 'AUTH'
    const data = await saveAppAccess(app.id, {
      accessMode: accessForm.accessMode,
      roles: auth ? accessForm.roles : [],
      users: auth ? parseUsers(accessForm.usersText) : [],
    })
    detail.value = data
    await loadApps()
    accessVisible.value = false
    ElMessage.success(data.deployedVersion != null ? '访问权限已更新并同步到运行中的应用' : '访问权限已保存，部署后生效')
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    accessSaving.value = false
  }
}

// ---------- 日志 ----------

const logsVisible = ref(false)
const logsLoading = ref(false)
const logsLines = ref([])

async function openLogs() {
  const app = selectedApp.value
  if (!app) return
  logsVisible.value = true
  logsLoading.value = true
  logsLines.value = []
  try {
    const data = await getAppLogs(app.id, 200)
    logsLines.value = (data?.items || []).map((item) => item.line).filter(Boolean)
  } catch (error) {
    logsLines.value = []
    ElMessage.error(friendlyError(error))
  } finally {
    logsLoading.value = false
  }
}

// ---------- 数字员工绑定 ----------

const bindingsVisible = ref(false)
const bindingsSaving = ref(false)
const employees = ref([])
const bindingAgents = ref([])

async function openBindings() {
  const app = selectedApp.value
  if (!app) return
  bindingAgents.value = Array.isArray(app.bindings) ? app.bindings.map((item) => item.agentProfile) : []
  bindingsVisible.value = true
  if (employees.value.length === 0) {
    try {
      const data = await listDigitalEmployees()
      employees.value = (data?.profiles || []).filter((profile) => profile.agentProfile !== AGENT_PROFILE)
    } catch (error) {
      ElMessage.error(friendlyError(error))
    }
  }
}

async function saveBindings() {
  const app = selectedApp.value
  if (!app || bindingsSaving.value) return
  bindingsSaving.value = true
  try {
    detail.value = await setAppBindings(app.id, bindingAgents.value)
    await loadApps()
    bindingsVisible.value = false
    ElMessage.success('绑定关系已保存')
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    bindingsSaving.value = false
  }
}

function employeeLabel(profile) {
  return profile?.label || profile?.agentProfile || ''
}

function bindingLabel(agentProfile) {
  const found = employees.value.find((profile) => profile.agentProfile === agentProfile)
  return found ? employeeLabel(found) : agentProfile
}

// ---------- 展示辅助 ----------

function statusMeta(status) {
  return STATUS_META[status] || { label: status || '未知', type: 'info' }
}

function appStatus(app) {
  if (!app) return { label: '—', type: 'info' }
  if (app.liveStatus && STATUS_META[app.liveStatus]) return STATUS_META[app.liveStatus]
  return statusMeta(app.status)
}

function toolLabel(tool) {
  return TOOL_LABELS[tool] || tool || '需要确认的操作'
}

function accessText(app) {
  if (!app) return ''
  if (app.accessMode === 'PUBLIC') return '免登录公开访问'
  const parts = []
  if (app.accessRoles?.length) {
    const labels = app.accessRoles.map((role) => ROLE_OPTIONS.find((item) => item.value === role)?.label || role)
    parts.push(`角色：${labels.join('、')}`)
  }
  if (app.accessUsers?.length) parts.push(`指定用户：${app.accessUsers.length} 人`)
  return parts.length ? `授权登录访问（${parts.join('；')}）` : '授权登录访问'
}

function accessType(app) {
  return app?.accessMode === 'PUBLIC' ? 'warning' : 'success'
}

function accessShort(app) {
  return app?.accessMode === 'PUBLIC' ? '公开' : '授权'
}

function taskStateLabel(state) {
  return (
    {
      CREATED: '已创建',
      AUTHORIZED: '已授权',
      QUEUED: '排队中',
      RUNNING: '执行中',
      WAITING_APPROVAL: '等待审批',
      COMPLETED: '已完成',
      FAILED: '失败',
      CANCELLED: '已取消',
      TIMEOUT: '超时',
    }[state] || state || '—'
  )
}

function taskStateType(state) {
  if (state === 'COMPLETED') return 'success'
  if (['FAILED', 'TIMEOUT', 'CANCELLED'].includes(state)) return 'danger'
  if (state === 'WAITING_APPROVAL') return 'warning'
  if (state === 'RUNNING') return 'primary'
  return 'info'
}

function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', { hour12: false })
}

function formatBytes(value) {
  if (!value) return '0 B'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}

function friendlyError(error) {
  if (error?.code === 'GW_UNREACHABLE' || error?.status === 502) return '网关暂不可用，请稍后重试。'
  if (error?.status === 401) return '登录已失效，请重新登录。'
  return error?.message || '请求失败，请稍后重试。'
}

watch(selectedId, (id, prev) => {
  if (id !== prev && id) loadDetail(id)
  if (!id) detail.value = null
})

onMounted(async () => {
  if (!session.user) {
    try {
      await loadUser()
    } catch {
      return
    }
  }
  await loadApps()
  if (!selectedId.value && apps.value.length > 0) {
    selectedId.value = apps.value[0].id
  }
})

onBeforeUnmount(stopPolling)
</script>

<template>
  <div class="workshop-page">
    <div class="page-card hero-card">
      <div class="hero-copy">
        <div class="eyebrow">APP WORKSHOP · DSH</div>
        <h2>应用工坊</h2>
        <p class="sub">
          用对话描述业务想法，应用工坊工程师生成轻量 Web 应用；部署、权限变更等高风险操作会先请你确认，确认后自动部署到独立容器供访问。
        </p>
      </div>
      <div class="hero-side">
        <div class="hero-stats">
          <div class="stat">
            <b>{{ stats.total }}</b>
            <span>我的应用</span>
          </div>
          <div class="stat">
            <b>{{ stats.running }}</b>
            <span>运行中</span>
          </div>
          <div class="stat">
            <b>{{ stats.publicCount }}</b>
            <span>公开访问</span>
          </div>
        </div>
        <el-button :loading="appsLoading" @click="refreshAll">刷新</el-button>
      </div>
    </div>

    <div class="workshop-grid">
      <!-- 应用目录 -->
      <section class="page-card panel directory-panel">
        <div class="panel-head">
          <div>
            <h3>应用目录</h3>
            <p class="panel-sub">对话创建或部署成功后自动出现在这里</p>
          </div>
          <el-button type="primary" plain size="small" :disabled="!runner" @click="startNewApp">新建</el-button>
        </div>
        <el-input v-model="appKeyword" placeholder="搜索应用名称、标识" clearable size="small" />
        <div v-if="appsError" class="inline-error">{{ appsError }}</div>
        <div v-if="appsLoading && apps.length === 0" class="directory-loading">
          <el-skeleton :rows="4" animated />
        </div>
        <el-empty
          v-else-if="filteredApps.length === 0"
          :image-size="56"
          :description="appKeyword ? '没有匹配的应用' : '还没有应用，先在对话框描述一个想法吧'"
        />
        <div v-else class="app-list">
          <button
            v-for="app in filteredApps"
            :key="app.id"
            type="button"
            class="app-item"
            :class="{ active: selectedId === app.id }"
            @click="selectApp(app)"
          >
            <div class="app-item-top">
              <span class="app-name">{{ app.name }}</span>
              <el-tag size="small" :type="appStatus(app).type" effect="light">{{ appStatus(app).label }}</el-tag>
            </div>
            <div class="app-slug mono">/apps/{{ app.slug }}/</div>
            <div class="app-item-meta">
              <el-tag size="small" :type="accessType(app)" effect="plain">{{ accessShort(app) }}</el-tag>
              <span class="muted">v{{ app.currentVersion || 0 }}</span>
              <span v-if="app.deployedVersion">运行 v{{ app.deployedVersion }}</span>
              <span v-if="!app.canManage" class="muted">只读</span>
            </div>
          </button>
        </div>
      </section>

      <!-- 对话与任务 -->
      <section class="page-card panel chat-panel">
        <div class="panel-head chat-head">
          <div class="agent-id">
            <div class="agent-avatar">工</div>
            <div>
              <h3>应用工坊工程师</h3>
              <p class="panel-sub">数字员工 <span class="mono">inloe-app-builder</span> · 部署前需你确认</p>
            </div>
          </div>
          <el-button v-if="task && isActive" size="small" :loading="canceling" @click="cancelCurrentTask">
            取消任务
          </el-button>
        </div>

        <div class="chat-scroll">
          <div v-if="messages.length === 0" class="welcome-block">
            <div class="welcome-title">想做一个什么应用？</div>
            <p class="welcome-desc">
              可以描述表单、台账、查询工具、数据看板等需求；说明是否需要登录授权（默认授权登录，也可以要求免登录公开访问）。
            </p>
            <div class="prompt-list">
              <button
                v-for="prompt in DEMO_PROMPTS"
                :key="prompt"
                type="button"
                class="prompt-chip"
                :disabled="!runner"
                @click="usePrompt(prompt)"
              >
                {{ prompt }}
              </button>
            </div>
          </div>

          <div v-for="message in messages" :key="message.id" class="message-row" :class="message.role">
            <div class="bubble">
              <div class="bubble-text">{{ message.content }}</div>
              <div v-if="message.role === 'assistant' && message.data" class="result-card">
                <div v-if="message.data.appId" class="result-head">
                  <span class="result-title">{{ message.data.name || `应用 #${message.data.appId}` }}</span>
                  <el-tag v-if="message.data.deployed" type="success" size="small" effect="light">已部署</el-tag>
                  <el-tag v-else type="info" size="small" effect="light">草稿 / 未部署</el-tag>
                </div>
                <div v-if="message.data.appId" class="result-meta">
                  <span v-if="message.data.version">版本 v{{ message.data.version }}</span>
                  <span v-if="message.data.accessMode">
                    {{ message.data.accessMode === 'PUBLIC' ? '免登录公开访问' : '授权登录访问' }}
                  </span>
                  <span v-if="message.data.url" class="mono">{{ message.data.url }}</span>
                </div>
                <ul v-if="message.data.changes?.length" class="result-list">
                  <li v-for="item in message.data.changes" :key="item">{{ item }}</li>
                </ul>
                <div v-if="message.data.appId" class="result-actions">
                  <el-button size="small" type="primary" plain @click="selectApp({ id: message.data.appId })">
                    查看应用详情
                  </el-button>
                  <el-button
                    v-if="message.data.deployed && message.data.url"
                    size="small"
                    type="primary"
                    @click="openApp({ slug: message.data.slug, url: message.data.url, deployedVersion: message.data.version })"
                  >
                    打开应用
                  </el-button>
                </div>
                <div v-if="message.issues?.length" class="result-issues">
                  <div v-for="issue in message.issues" :key="issue">{{ issue }}</div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="task" class="task-card">
            <div class="task-head">
              <div class="task-title">
                <span class="pulse-dot" :class="{ idle: !isActive }"></span>
                <span>{{ taskStateLabel(task.state) }}</span>
                <span class="mono task-id">{{ task.taskId }}</span>
              </div>
              <el-tag :type="taskStateType(task.state)" size="small" effect="dark">
                {{ taskStateLabel(task.state) }}
              </el-tag>
            </div>

            <div v-if="isActive" class="task-progress">{{ latestEventText || '应用工坊工程师正在执行…' }}</div>

            <div v-if="pendingApprovals.length" class="approval-list">
              <div class="approval-head">
                <b>需要你确认（{{ pendingApprovals.length }}）</b>
                <span class="muted">确认后数字员工会继续执行该操作</span>
              </div>
              <div v-for="approval in pendingApprovals" :key="approval.approvalId" class="approval-item">
                <div class="approval-main">
                  <div class="approval-title">
                    <span>{{ toolLabel(approval.tool) }}</span>
                    <el-tag v-if="approval.level" size="small" type="warning" effect="plain">{{ approval.level }}</el-tag>
                  </div>
                  <div v-if="approval.reason" class="approval-reason">{{ approval.reason }}</div>
                  <div class="mono approval-tool">{{ approval.tool }}</div>
                </div>
                <div class="approval-actions">
                  <el-button
                    type="primary"
                    size="small"
                    :loading="approvingId === `${approval.approvalId}-approve`"
                    :disabled="Boolean(approvingId)"
                    @click="resolveApproval(approval, 'approve')"
                  >
                    通过
                  </el-button>
                  <el-button
                    size="small"
                    :loading="approvingId === `${approval.approvalId}-reject`"
                    :disabled="Boolean(approvingId)"
                    @click="resolveApproval(approval, 'reject')"
                  >
                    拒绝
                  </el-button>
                </div>
              </div>
            </div>

            <div v-if="task.errorCode" class="inline-error">错误码：{{ task.errorCode }}</div>
            <div v-if="taskError" class="inline-error">{{ taskError }}</div>

            <details v-if="recentEvents.length" class="event-details" :open="isActive">
              <summary>执行过程（{{ recentEvents.length }}）</summary>
              <div class="event-list">
                <div v-for="event in recentEvents" :key="event.key" class="event-row">
                  <span class="event-label">{{ event.label }}</span>
                  <span v-if="event.detail" class="event-detail">{{ event.detail }}</span>
                  <span class="event-time">{{ formatTime(event.at) }}</span>
                </div>
              </div>
            </details>
          </div>

          <div v-if="!isActive && task && taskError" class="inline-error">{{ taskError }}</div>
        </div>

        <div class="composer">
          <div v-if="contextApp" class="context-chip">
            <span>正在修改：{{ contextApp.name }} <span class="mono">#{{ contextApp.id }}</span></span>
            <button type="button" class="chip-clear" @click="clearContextApp">×</button>
          </div>
          <el-input
            ref="composerRef"
            v-model="input"
            type="textarea"
            :rows="3"
            resize="none"
            :disabled="!runner || submitting"
            placeholder="描述你想创建或修改的应用，例如：做一个设备巡检台账，支持新增、筛选和导出 CSV，免登录公开访问…"
            @keydown.meta.enter.prevent="submitTask"
            @keydown.ctrl.enter.prevent="submitTask"
          />
          <div class="composer-foot">
            <span v-if="!runner" class="muted">当前账号为只读角色，仅提交人/管理员可发起任务</span>
            <span v-else class="muted">Ctrl / ⌘ + Enter 发送 · 部署、权限变更、删除等操作会弹出确认</span>
            <el-button type="primary" :loading="submitting" :disabled="!runner || !input.trim()" @click="submitTask">
              发送
            </el-button>
          </div>
        </div>
      </section>

      <!-- 应用详情 -->
      <section class="page-card panel detail-panel">
        <div class="panel-head">
          <div>
            <h3>应用详情</h3>
            <p class="panel-sub">版本、访问权限与运行状态</p>
          </div>
          <el-button v-if="selectedApp" size="small" :loading="detailLoading" @click="loadDetail(selectedId)">刷新</el-button>
        </div>

        <div v-if="detailError" class="inline-error">{{ detailError }}</div>

        <div v-if="!selectedApp" class="detail-empty">
          <el-empty :image-size="64" description="选择左侧应用或通过对话创建新应用">
            <el-button v-if="runner" type="primary" @click="startNewApp">开始对话创建</el-button>
          </el-empty>
        </div>

        <div v-else class="detail-body">
          <div class="detail-head">
            <div>
              <h4>{{ selectedApp.name }}</h4>
              <div class="mono detail-slug">#{{ selectedApp.id }} · /apps/{{ selectedApp.slug }}/</div>
            </div>
            <el-tag :type="appStatus(selectedApp).type" effect="dark">{{ appStatus(selectedApp).label }}</el-tag>
          </div>
          <p v-if="selectedApp.description" class="detail-desc">{{ selectedApp.description }}</p>

          <div class="url-box">
            <span class="mono">{{ selectedApp.url || `/apps/${selectedApp.slug}/` }}</span>
            <div class="url-actions">
              <el-button size="small" text type="primary" @click="copyUrl(selectedApp)">复制</el-button>
              <el-button
                size="small"
                text
                type="primary"
                :disabled="selectedApp.deployedVersion == null || selectedApp.liveStatus === 'STOPPED'"
                @click="openApp(selectedApp)"
              >
                打开
              </el-button>
            </div>
          </div>

          <div v-if="selectedApp.lastError" class="inline-error">
            最近错误：{{ selectedApp.lastError }}
          </div>

          <div class="detail-actions">
            <el-button v-if="runner" type="primary" @click="continueModify(selectedApp)">继续修改</el-button>
            <el-button :disabled="!selectedApp.currentVersion" @click="openPreview(selectedApp)">预览</el-button>
            <el-button
              v-if="selectedApp.canManage && selectedApp.currentVersion > 0 && selectedApp.currentVersion !== selectedApp.deployedVersion"
              type="primary"
              plain
              :loading="busyAction === 'deploy'"
              :disabled="Boolean(busyAction)"
              @click="deploySelected"
            >
              部署 v{{ selectedApp.currentVersion }}
            </el-button>
            <el-button
              v-if="selectedApp.canManage && selectedApp.deployedVersion != null && selectedApp.liveStatus === 'RUNNING'"
              :loading="busyAction === 'stop'"
              :disabled="Boolean(busyAction)"
              @click="stopSelected"
            >
              停止
            </el-button>
            <el-button
              v-if="selectedApp.canManage && selectedApp.deployedVersion != null && selectedApp.liveStatus !== 'RUNNING'"
              type="success"
              plain
              :loading="busyAction === 'restart'"
              :disabled="Boolean(busyAction)"
              @click="restartSelected"
            >
              启动
            </el-button>
          </div>
          <div v-if="selectedApp.canManage" class="detail-actions secondary">
            <el-button size="small" @click="openAccess">访问权限</el-button>
            <el-button size="small" @click="openBindings">绑定数字员工</el-button>
            <el-button size="small" :disabled="selectedApp.deployedVersion == null" @click="openLogs">日志</el-button>
            <el-button size="small" type="danger" plain :loading="busyAction === 'delete'" @click="deleteSelected">
              删除
            </el-button>
          </div>
          <div v-if="!selectedApp.canManage" class="readonly-hint">只有应用创建人或管理员可以部署、修改权限或删除</div>

          <div class="info-grid">
            <div class="info-item">
              <span class="info-label">访问方式</span>
              <el-tag :type="accessType(selectedApp)" size="small" effect="light">{{ accessText(selectedApp) }}</el-tag>
            </div>
            <div class="info-item">
              <span class="info-label">当前版本</span>
              <span>{{ selectedApp.currentVersion ? `v${selectedApp.currentVersion}` : '未生成' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">已部署版本</span>
              <span>{{ selectedApp.deployedVersion ? `v${selectedApp.deployedVersion}` : '未部署' }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">容器副本</span>
              <span v-if="selectedApp.runtime">
                {{ selectedApp.runtime.readyReplicas ?? 0 }} / {{ selectedApp.runtime.replicas ?? 0 }} 就绪
              </span>
              <span v-else>未创建</span>
            </div>
          </div>

          <div class="section-block">
            <div class="section-head">
              <h5>版本记录</h5>
              <span class="muted">{{ selectedApp.versions?.length || 0 }} 个版本</span>
            </div>
            <div v-if="!selectedApp.versions?.length" class="muted">暂无版本，应用工坊工程师写入文件后会出现在这里。</div>
            <div v-else class="version-list">
              <div v-for="version in selectedApp.versions" :key="version.version" class="version-item">
                <div class="version-main">
                  <div class="version-title">
                    <b>v{{ version.version }}</b>
                    <el-tag v-if="version.deployed" type="success" size="small" effect="light">运行中</el-tag>
                  </div>
                  <div v-if="version.note" class="version-note">{{ version.note }}</div>
                  <div class="version-meta">
                    {{ version.fileCount }} 个文件 · {{ formatBytes(version.totalBytes) }} · {{ formatTime(version.createdAt) }}
                  </div>
                  <div v-if="version.files?.length" class="version-files">
                    <span v-for="file in version.files" :key="file" class="file-chip mono">{{ file }}</span>
                  </div>
                </div>
                <el-button
                  v-if="selectedApp.canManage && selectedApp.deployedVersion != null && !version.deployed"
                  size="small"
                  text
                  type="primary"
                  :loading="busyAction === `rollback-${version.version}`"
                  :disabled="Boolean(busyAction)"
                  @click="rollbackTo(version)"
                >
                  回滚
                </el-button>
              </div>
            </div>
          </div>

          <div class="section-block">
            <div class="section-head">
              <h5>关联数字员工</h5>
              <el-button v-if="selectedApp.canManage" size="small" text type="primary" @click="openBindings">配置</el-button>
            </div>
            <div v-if="selectedApp.bindings?.length" class="binding-list">
              <el-tag v-for="binding in selectedApp.bindings" :key="binding.agentProfile" size="small" effect="plain">
                {{ bindingLabel(binding.agentProfile) }}
              </el-tag>
            </div>
            <div v-else class="muted">尚未绑定数字员工</div>
          </div>

          <div v-if="selectedApp.manifest" class="section-block">
            <details class="manifest-details">
              <summary>应用清单 inloe-app.json</summary>
              <pre class="manifest-pre">{{ JSON.stringify(selectedApp.manifest, null, 2) }}</pre>
            </details>
          </div>
        </div>
      </section>
    </div>

    <!-- 预览 -->
    <el-dialog v-model="previewVisible" width="min(1080px, 94vw)" top="5vh" append-to-body>
      <template #header>
        <div class="dialog-title">
          <span>应用预览 · {{ selectedApp?.name }}</span>
          <el-tag v-if="selectedApp" size="small" type="info" effect="plain">当前版本 v{{ selectedApp.currentVersion }}</el-tag>
        </div>
      </template>
      <div class="preview-wrap">
        <iframe :key="previewFrameKey" :src="previewSrc" title="应用预览" class="preview-frame"></iframe>
      </div>
      <template #footer>
        <span class="muted preview-hint">预览加载当前版本文件；部署后通过 /apps/{{ selectedApp?.slug }}/ 访问正式版本。</span>
        <el-button @click="previewVisible = false">关闭</el-button>
        <el-button v-if="selectedApp?.deployedVersion != null" type="primary" @click="openApp(selectedApp)">打开已部署应用</el-button>
      </template>
    </el-dialog>

    <!-- 访问权限 -->
    <el-dialog v-model="accessVisible" width="min(560px, 92vw)" append-to-body>
      <template #header>
        <div class="dialog-title">
          <span>访问权限 · {{ selectedApp?.name }}</span>
        </div>
      </template>
      <el-form label-position="top">
        <el-form-item label="访问方式">
          <el-radio-group v-model="accessForm.accessMode">
            <el-radio-button value="AUTH">授权登录访问</el-radio-button>
            <el-radio-button value="PUBLIC">免登录公开访问</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <div v-if="accessForm.accessMode === 'PUBLIC'" class="access-note">
          免登录公开访问：任何人拿到链接都能打开，不校验 Inloe 登录，但网关会按 IP 限流。
        </div>
        <template v-else>
          <el-form-item label="允许访问的角色">
            <el-checkbox-group v-model="accessForm.roles">
              <el-checkbox v-for="role in ROLE_OPTIONS" :key="role.value" :value="role.value">
                {{ role.label }}
              </el-checkbox>
            </el-checkbox-group>
          </el-form-item>
          <el-form-item label="额外授权的用户 ID（每行一个，可选）">
            <el-input
              v-model="accessForm.usersText"
              type="textarea"
              :rows="3"
              placeholder="例如：user_001&#10;user_002"
            />
          </el-form-item>
          <div class="access-note">角色与指定用户至少配置一项；用户打开应用时会校验 Inloe 登录会话。</div>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="accessVisible = false">取消</el-button>
        <el-button type="primary" :loading="accessSaving" @click="saveAccess">保存</el-button>
      </template>
    </el-dialog>

    <!-- 日志 -->
    <el-dialog v-model="logsVisible" width="min(820px, 94vw)" append-to-body>
      <template #header>
        <div class="dialog-title">
          <span>应用日志 · {{ selectedApp?.name }}</span>
        </div>
      </template>
      <div v-if="logsLoading" class="logs-loading"><el-skeleton :rows="5" animated /></div>
      <pre v-else-if="logsLines.length" class="logs-pre">{{ logsLines.join('\n') }}</pre>
      <el-empty v-else :image-size="56" description="暂无日志" />
      <template #footer>
        <el-button @click="openLogs">刷新</el-button>
        <el-button type="primary" @click="logsVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 绑定数字员工 -->
    <el-dialog v-model="bindingsVisible" width="min(640px, 92vw)" append-to-body>
      <template #header>
        <div class="dialog-title">
          <span>绑定数字员工 · {{ selectedApp?.name }}</span>
        </div>
      </template>
      <p class="access-note">绑定后该数字员工可在回答中推荐或打开此应用（应用数据读写接口将在后续版本开放）。</p>
      <el-checkbox-group v-model="bindingAgents" class="binding-options">
        <el-checkbox v-for="profile in employees" :key="profile.agentProfile" :value="profile.agentProfile">
          <span class="binding-option-label">{{ employeeLabel(profile) }}</span>
          <span class="mono binding-option-code">{{ profile.agentProfile }}</span>
        </el-checkbox>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="bindingsVisible = false">取消</el-button>
        <el-button type="primary" :loading="bindingsSaving" @click="saveBindings">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.workshop-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-card {
  background: #fff;
  border: 1px solid #eceef2;
  border-radius: 14px;
  box-shadow: 0 1px 2px rgba(15, 17, 21, 0.04);
}

.hero-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
  padding: 20px 24px;
  background: linear-gradient(120deg, #ffffff 0%, #f5f8ff 60%, #eef4ff 100%);
}

.eyebrow {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: #5b7cfa;
  font-weight: 600;
}

.hero-copy h2 {
  margin: 4px 0 6px;
  font-size: 22px;
  color: #0f1115;
}

.hero-copy .sub {
  margin: 0;
  color: #61666b;
  font-size: 13px;
  line-height: 1.6;
  max-width: 680px;
}

.hero-side {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-shrink: 0;
}

.hero-stats {
  display: flex;
  gap: 18px;
}

.stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 56px;
}

.stat b {
  font-size: 20px;
  color: #0f1115;
}

.stat span {
  font-size: 12px;
  color: #8a9099;
}

.workshop-grid {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr) 360px;
  gap: 16px;
  align-items: start;
}

.panel {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 680px;
}

.directory-panel {
  max-height: calc(100vh - 190px);
}

.chat-panel {
  height: calc(100vh - 190px);
  min-height: 680px;
  overflow: hidden;
}

.detail-panel {
  max-height: calc(100vh - 190px);
  overflow-y: auto;
}

.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.panel-head h3 {
  margin: 0;
  font-size: 15px;
  color: #0f1115;
}

.panel-sub {
  margin: 3px 0 0;
  font-size: 12px;
  color: #8a9099;
}

.chat-head {
  align-items: center;
}

.agent-id {
  display: flex;
  align-items: center;
  gap: 10px;
}

.agent-avatar {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, #4f7cff, #7c5cff);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 14px;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.muted {
  color: #8a9099;
  font-size: 12px;
}

.inline-error {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-word;
}

/* Directory */
.directory-loading {
  padding: 8px 0;
}

.app-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  padding-right: 2px;
}

.app-item {
  text-align: left;
  width: 100%;
  border: 1px solid #eceef2;
  background: #fafbfc;
  border-radius: 10px;
  padding: 10px 12px;
  cursor: pointer;
  transition: all 0.15s ease;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.app-item:hover {
  border-color: #bfd0ff;
  background: #f5f8ff;
}

.app-item.active {
  border-color: #4f7cff;
  background: #eef3ff;
  box-shadow: 0 0 0 2px rgba(79, 124, 255, 0.12);
}

.app-item-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.app-name {
  font-weight: 600;
  font-size: 13px;
  color: #0f1115;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-slug {
  font-size: 11px;
  color: #8a9099;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-item-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #61666b;
  flex-wrap: wrap;
}

/* Chat */
.chat-scroll {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 4px 8px 0;
}

.welcome-block {
  background: #f7f9fc;
  border: 1px dashed #d7deea;
  border-radius: 12px;
  padding: 18px;
}

.welcome-title {
  font-weight: 700;
  color: #0f1115;
  font-size: 15px;
  margin-bottom: 4px;
}

.welcome-desc {
  margin: 0 0 12px;
  color: #61666b;
  font-size: 13px;
  line-height: 1.6;
}

.prompt-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.prompt-chip {
  text-align: left;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid #dfe6f3;
  background: #fff;
  color: #364152;
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
  transition: all 0.15s;
}

.prompt-chip:hover:not(:disabled) {
  border-color: #4f7cff;
  color: #2f57d8;
  background: #f5f8ff;
}

.prompt-chip:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.message-row {
  display: flex;
}

.message-row.user {
  justify-content: flex-end;
}

.bubble {
  max-width: 88%;
  border-radius: 12px;
  padding: 10px 13px;
  font-size: 13px;
  line-height: 1.65;
  word-break: break-word;
}

.message-row.user .bubble {
  background: #3f6df5;
  color: #fff;
  border-bottom-right-radius: 4px;
}

.message-row.assistant .bubble {
  background: #f5f7fb;
  color: #1f2937;
  border-bottom-left-radius: 4px;
}

.bubble-text {
  white-space: pre-wrap;
}

.result-card {
  margin-top: 10px;
  background: #fff;
  border: 1px solid #e4e9f2;
  border-radius: 10px;
  padding: 10px 12px;
}

.result-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.result-title {
  font-weight: 700;
  color: #0f1115;
}

.result-meta {
  margin-top: 5px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: #61666b;
}

.result-list {
  margin: 8px 0 0;
  padding-left: 18px;
  color: #364152;
  font-size: 12px;
}

.result-actions {
  margin-top: 10px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.result-issues {
  margin-top: 8px;
  color: #b45309;
  font-size: 12px;
}

.task-card {
  background: #fff;
  border: 1px solid #dce3ee;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.task-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.task-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #0f1115;
}

.task-id {
  font-size: 11px;
  font-weight: 400;
  color: #8a9099;
}

.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #3f6df5;
  box-shadow: 0 0 0 0 rgba(63, 109, 245, 0.5);
  animation: pulse 1.4s infinite;
}

.pulse-dot.idle {
  background: #b6bcc6;
  animation: none;
  box-shadow: none;
}

@keyframes pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(63, 109, 245, 0.45);
  }
  70% {
    box-shadow: 0 0 0 7px rgba(63, 109, 245, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(63, 109, 245, 0);
  }
}

.task-progress {
  background: #f4f7ff;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  color: #3657c9;
  line-height: 1.5;
}

.approval-list {
  border: 1px solid #f5d7a1;
  background: #fffaf0;
  border-radius: 10px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.approval-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #92400e;
}

.approval-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  background: #fff;
  border: 1px solid #f1e2c2;
  border-radius: 8px;
  padding: 9px 10px;
}

.approval-main {
  min-width: 0;
}

.approval-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #3b2a0b;
}

.approval-reason {
  margin-top: 3px;
  font-size: 12px;
  color: #6b5a39;
  line-height: 1.5;
  word-break: break-word;
}

.approval-tool {
  margin-top: 2px;
  font-size: 10px;
  color: #a59374;
}

.approval-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.event-details summary {
  font-size: 12px;
  color: #61666b;
  cursor: pointer;
  user-select: none;
}

.event-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 150px;
  overflow-y: auto;
}

.event-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  gap: 8px;
  font-size: 11px;
  color: #61666b;
  align-items: baseline;
}

.event-label {
  font-weight: 600;
  color: #364152;
}

.event-detail {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-time {
  color: #a0a6af;
  white-space: nowrap;
}

.composer {
  border-top: 1px solid #eef0f4;
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.context-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  background: #eef3ff;
  color: #2f57d8;
  border: 1px solid #d6e2ff;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
}

.chip-clear {
  border: none;
  background: transparent;
  color: #2f57d8;
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
  padding: 0 2px;
}

.composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

/* Detail */
.detail-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.detail-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.detail-head h4 {
  margin: 0;
  font-size: 16px;
  color: #0f1115;
}

.detail-slug {
  margin-top: 3px;
  font-size: 11px;
  color: #8a9099;
  word-break: break-all;
}

.detail-desc {
  margin: 0;
  font-size: 12px;
  color: #61666b;
  line-height: 1.6;
}

.url-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: #f7f9fc;
  border: 1px solid #e6ebf3;
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 12px;
  color: #364152;
}

.url-box > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.url-actions {
  display: flex;
  flex-shrink: 0;
}

.detail-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.detail-actions.secondary {
  padding-top: 2px;
}

.detail-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.readonly-hint {
  font-size: 12px;
  color: #8a9099;
}

.info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.info-item {
  background: #fafbfc;
  border: 1px solid #eef0f4;
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #1f2937;
  align-items: flex-start;
}

.info-label {
  font-size: 11px;
  color: #8a9099;
}

.section-block {
  border-top: 1px solid #eef0f4;
  padding-top: 12px;
}

.section-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.section-head h5 {
  margin: 0;
  font-size: 13px;
  color: #0f1115;
}

.version-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.version-item {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
  border: 1px solid #eef0f4;
  border-radius: 8px;
  padding: 8px 10px;
  background: #fafbfc;
}

.version-main {
  min-width: 0;
  flex: 1;
}

.version-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.version-note {
  margin-top: 3px;
  font-size: 12px;
  color: #4b5563;
  line-height: 1.5;
  word-break: break-word;
}

.version-meta {
  margin-top: 3px;
  font-size: 11px;
  color: #8a9099;
}

.version-files {
  margin-top: 5px;
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.file-chip {
  font-size: 10px;
  background: #eef2f8;
  color: #4b5563;
  border-radius: 4px;
  padding: 1px 5px;
}

.binding-list {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.manifest-details summary {
  font-size: 12px;
  color: #61666b;
  cursor: pointer;
}

.manifest-pre {
  margin: 8px 0 0;
  background: #0f172a;
  color: #dbe4f0;
  border-radius: 8px;
  padding: 10px;
  font-size: 11px;
  line-height: 1.5;
  overflow-x: auto;
  max-height: 220px;
}

/* Dialogs */
.dialog-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: #0f1115;
}

.preview-wrap {
  border: 1px solid #e6ebf3;
  border-radius: 10px;
  overflow: hidden;
  background: #f7f9fc;
}

.preview-frame {
  width: 100%;
  height: 68vh;
  border: none;
  display: block;
  background: #fff;
}

.preview-hint {
  margin-right: 12px;
}

.access-note {
  background: #f7f9fc;
  border: 1px solid #e6ebf3;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  color: #61666b;
  line-height: 1.6;
  margin-bottom: 12px;
}

.logs-pre {
  margin: 0;
  background: #0f172a;
  color: #dbe4f0;
  border-radius: 8px;
  padding: 12px;
  font-size: 11px;
  line-height: 1.55;
  max-height: 60vh;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.logs-loading {
  padding: 8px 0;
}

.binding-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.binding-options :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
  padding: 6px 8px;
  border: 1px solid #eef0f4;
  border-radius: 8px;
  width: 100%;
}

.binding-option-label {
  margin-right: 8px;
}

.binding-option-code {
  font-size: 11px;
  color: #8a9099;
}

@media (max-width: 1280px) {
  .workshop-grid {
    grid-template-columns: 240px minmax(0, 1fr) 320px;
  }
}

@media (max-width: 1080px) {
  .workshop-grid {
    grid-template-columns: 1fr;
  }

  .directory-panel,
  .chat-panel,
  .detail-panel {
    max-height: none;
    height: auto;
  }

  .chat-panel {
    min-height: 560px;
  }

  .chat-scroll {
    max-height: 520px;
  }
}
</style>
