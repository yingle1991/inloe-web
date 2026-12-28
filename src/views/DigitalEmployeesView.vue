<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  cancelTask,
  canRunTask,
  createSolutionSkill,
  createTask,
  deleteSolutionSkill,
  exportSolutionSkills,
  getSolutionSkillUsage,
  getTask,
  importSolutionSkills,
  isAdmin as hasAdminRole,
  listDigitalEmployees,
  listSolutionSkillVersions,
  listSolutionSkills,
  resetSolutionSkill,
  restoreSolutionSkillVersion,
  updateSolutionSkill,
} from '../api'
import { state as session } from '../store'
import { formatTime, taskStateLabel } from '../format'

const FAMILY_META = {
  solution: { label: '行业方案', short: '行业方案', tag: 'success', desc: '从 solution_templates 迁移的行业助手' },
  bbmg: { label: '标书审查', short: '标书审查', tag: 'warning', desc: 'BBMG 标书审查环节数字员工' },
  standard: { label: '标准员工', short: '标准', tag: 'info', desc: '招投标核心数字员工' },
}

const STANDARD_LABELS = {
  'bid-analysis': '招标文件分析',
  'credit-match': '资格审查匹配',
  'tech-plan': '技术方案分析',
  'price-analysis': '报价分析',
  'bid-domain-review': '招采域复核',
  'bid-ask': '招采问数',
}

const STANDARD_DESCRIPTIONS = {
  'bid-analysis': '解析招标文件并输出项目概况、资格条件、评分办法、风险与澄清问题。',
  'credit-match': '基于招标要求与投标材料做资格审查匹配，定位资格缺口与证明材料。',
  'tech-plan': '围绕技术需求与评分办法分析技术方案，提炼响要点与偏离风险。',
  'price-analysis': '分析报价构成、评分口径与异常价格风险，辅助报价决策。',
  'bid-domain-review': '招采域条款抽取、索引矩阵、投标人识别、响应检查与报告导出。',
  'bid-ask': '面向招采制度、项目数据与知识库的问答助手，支持数据工具与知识检索。',
}

const STANDARD_TASK_TYPES = {
  'bid-analysis': 'BID_DOCUMENT_ANALYSIS',
  'credit-match': 'BID_DOCUMENT_ANALYSIS',
  'tech-plan': 'BID_DOCUMENT_ANALYSIS',
  'price-analysis': 'BID_DOCUMENT_ANALYSIS',
  'bid-domain-review': 'bid-domain-review',
  'bid-ask': 'bid-ask',
}

const TERMINAL_STATES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMEOUT'])
const ACTIVE_STATES = new Set(['CREATED', 'AUTHORIZED', 'QUEUED', 'RUNNING', 'WAITING_APPROVAL'])
const ACCENTS = [
  ['#2563eb', '#60a5fa'],
  ['#0f766e', '#2dd4bf'],
  ['#7c3aed', '#a78bfa'],
  ['#b45309', '#fbbf24'],
  ['#be123c', '#fb7185'],
  ['#0369a1', '#38bdf8'],
  ['#4338ca', '#818cf8'],
  ['#15803d', '#4ade80'],
]
const MAX_POLL_MS = 5 * 60 * 1000

const loading = ref(false)
const profiles = ref([])
const errorText = ref('')
const activeFamily = ref('solution')
const keyword = ref('')

const dialogVisible = ref(false)
const selected = ref(null)
const question = ref('')
const submitting = ref(false)
const canceling = ref(false)
const task = ref(null)
const taskError = ref('')
let pollTimer = null
let pollStartedAt = 0

const runner = computed(() => canRunTask(session.user))
const admin = computed(() => hasAdminRole(session.user))

const skillPanelVisible = ref(false)
const skillPanelProfile = ref(null)
const skillList = ref([])
const skillsLoading = ref(false)
const skillsError = ref('')
const togglingSkillId = ref('')
const resettingSkillId = ref('')
const deletingSkillId = ref('')
const skillEditorVisible = ref(false)
const skillEditing = ref(null)
const skillSaving = ref(false)
const skillFormErrors = ref({})
const EMPTY_SKILL_FORM = { dshName: '', name: '', description: '', instructions: '', enabled: true }
const skillForm = ref({ ...EMPTY_SKILL_FORM })
const skillVersions = ref([])
const skillVersionsLoading = ref(false)
const skillUsage = ref([])
const skillExporting = ref(false)
const skillRestoringVersionId = ref(null)
const skillImportVisible = ref(false)
const skillImportText = ref('')
const skillImportError = ref('')
const skillImporting = ref(false)
const SKILL_VERSION_ACTION_LABELS = {
  create: '新增自定义技能',
  update: '编辑技能',
  delete: '删除自定义技能',
  reset: '恢复默认',
  import: '导入 Skill 包',
  restore: '恢复历史版本',
}
const skillUsageBySkill = computed(() => new Map(skillUsage.value.map((item) => [item.skillId, item])))
const skillUsageTotal = computed(() =>
  skillUsage.value.reduce((sum, item) => sum + Number(item.usageCount || 0), 0),
)
function skillUsageFor(skillId) {
  return skillUsageBySkill.value.get(skillId) || null
}
function skillVersionActionLabel(action) {
  return SKILL_VERSION_ACTION_LABELS[action] || action || '变更'
}
const skillPanelTitle = computed(() =>
  skillPanelProfile.value
    ? `维护 Skill · ${displayLabel(skillPanelProfile.value)}`
    : '维护 Skill',
)

const counts = computed(() => {
  const result = { all: profiles.value.length, solution: 0, bbmg: 0, standard: 0 }
  profiles.value.forEach((profile) => {
    const family = profile.family || 'standard'
    if (result[family] !== undefined) result[family] += 1
  })
  return result
})

const tabs = computed(() => [
  { key: 'solution', label: '行业方案', count: counts.value.solution },
  { key: 'bbmg', label: '标书审查', count: counts.value.bbmg },
  { key: 'standard', label: '标准员工', count: counts.value.standard },
  { key: 'all', label: '全部', count: counts.value.all },
])

const filteredProfiles = computed(() => {
  const term = keyword.value.trim().toLowerCase()
  return profiles.value.filter((profile) => {
    const family = profile.family || 'standard'
    if (activeFamily.value !== 'all' && family !== activeFamily.value) return false
    if (!term) return true
    const haystack = [
      displayLabel(profile),
      profile.agentProfile,
      profile.templateId,
      profile.industry,
      profile.role,
      profile.description,
      ...(profile.skills || []).flatMap((skill) => [skill.name, skill.skillId, skill.description]),
      ...(profile.demoQuestions || []),
    ].filter(Boolean).join(' ').toLowerCase()
    return haystack.includes(term)
  })
})

const demoQuestions = computed(() => selected.value?.demoQuestions || [])
const isActive = computed(() => ACTIVE_STATES.has(task.value?.state))
const runPlaceholder = computed(() => {
  if (selected.value?.family === 'solution' || selected.value?.agentProfile === 'bid-ask') {
    return '描述你的问题，或点击上方示例问题…'
  }
  return '输入任务要求或材料说明…'
})

const envelope = computed(() => {
  const raw = task.value?.result
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const nested = raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result)
    ? raw.result
    : raw
  if (nested.data && typeof nested.data === 'object' && !Array.isArray(nested.data)) return nested
  if (typeof nested.summary === 'string' || typeof nested.decision === 'string') {
    return { ...nested, data: nested }
  }
  return null
})
const resultData = computed(() => envelope.value?.data || {})
const resultIssues = computed(() => (Array.isArray(envelope.value?.issues) ? envelope.value.issues : []))
const hasSolutionView = computed(() => {
  const data = resultData.value
  return Boolean(
    data &&
      (typeof data.summary === 'string' ||
        typeof data.decision === 'string' ||
        textList(data.next_steps).length ||
        textList(data.risk_notes).length ||
        textList(data.citations).length),
  )
})
const prettyResult = computed(() =>
  task.value?.result ? JSON.stringify(task.value.result, null, 2) : '',
)
const bidAskSource = computed(() => {
  const raw = task.value?.result
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const nested = raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result)
    ? raw.result
    : raw
  const candidates = [nested, raw.data]
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    if (candidate.schemaVersion === 'bid-ask/1.0' || typeof candidate.answer === 'string') return candidate
  }
  return null
})
const hasBidAskView = computed(() => Boolean(bidAskSource.value))
const bidAskAnswer = computed(() => {
  const answer = bidAskSource.value?.answer
  return typeof answer === 'string' ? answer.trim() : ''
})
const bidAskAnswerHtml = computed(() => renderBidAskAnswer(bidAskAnswer.value))
const bidAskCitations = computed(() => objectList(bidAskSource.value?.citations, false))
const bidAskDataMeta = computed(() => objectList(bidAskSource.value?.dataMeta, true))
const bidAskUsedTools = computed(() => stringList(bidAskSource.value?.usedTools))
const bidAskLimits = computed(() => stringList(bidAskSource.value?.limits))
const bidAskStatusLabel = computed(() => {
  const status = bidAskSource.value?.status
  if (status === 'succeeded') return '已回答'
  if (status === 'failed') return '未生成答案'
  return status || '已返回'
})
const resultStatusLabel = computed(() => {
  const status = envelope.value?.status
  return { ok: '正常完成', uncertain: '信息不足', error: '执行异常' }[status] || status
})
const resultStatusType = computed(() => {
  const status = envelope.value?.status
  return { ok: 'success', uncertain: 'warning', error: 'danger' }[status] || 'info'
})
const latestEventText = computed(() => {
  const events = task.value?.events || []
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const text = describeEvent(events[index])
    if (text) return text
  }
  return ''
})

function familyMeta(profile) {
  return FAMILY_META[profile?.family] || FAMILY_META.standard
}

function displayLabel(profile) {
  return profile?.label || STANDARD_LABELS[profile?.agentProfile] || profile?.agentProfile || '数字员工'
}

function displayDesc(profile) {
  return (
    profile?.description ||
    profile?.role ||
    STANDARD_DESCRIPTIONS[profile?.agentProfile] ||
    '网关已注册的招采数字员工。'
  )
}

function avatarText(profile) {
  if (profile?.industry) {
    const token = profile.industry.split(/[\s/、,，]+/).find(Boolean)
    if (token) return token.slice(0, 1)
  }
  return displayLabel(profile).slice(0, 1)
}

function accentStyle(profile) {
  const key = String(profile?.agentProfile || 'agent')
  let hash = 0
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0
  }
  const [from, to] = ACCENTS[hash % ACCENTS.length]
  return { background: `linear-gradient(135deg, ${from}, ${to})` }
}

function taskTypeFor(profile) {
  return profile?.taskType || STANDARD_TASK_TYPES[profile?.agentProfile] || profile?.agentProfile
}

function newRequestId() {
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function textList(value) {
  if (!Array.isArray(value)) return value ? [String(value)] : []
  return value
    .map((item) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object') {
        return item.title || item.name || item.documentName || item.label || JSON.stringify(item)
      }
      return String(item)
    })
    .filter(Boolean)
}

function citationText(item) {
  if (typeof item === 'string') return item
  if (!item || typeof item !== 'object') return String(item || '')
  return item.title || item.name || item.documentName || JSON.stringify(item)
}

function objectList(value, allowSingle) {
  if (Array.isArray(value)) {
    return value.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
  }
  if (allowSingle && value && typeof value === 'object' && !Array.isArray(value)) return [value]
  return []
}

function stringList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (typeof item === 'string') return item.trim()
      if (item == null) return ''
      return typeof item === 'object' ? JSON.stringify(item) : String(item)
    })
    .filter(Boolean)
}

const CITATION_KIND_LABELS = {
  knowledge: '知识库',
  data: '数仓',
  clause: '条款',
  finding: '评判',
  document: '项目文件',
}

function citationKindLabel(kind) {
  return CITATION_KIND_LABELS[kind] || kind || '引用'
}

const BID_ASK_META_LABELS = {
  trace_id: 'trace_id',
  data_as_of: '数据截至',
  mask_level: '脱敏级别',
  scope: '范围',
  source: '来源',
  asOf: '数据截至',
}

function metaEntries(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return []
  return Object.entries(meta)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => ({
      key,
      label: BID_ASK_META_LABELS[key] || key,
      value: typeof value === 'object' ? JSON.stringify(value) : String(value),
    }))
}

function renderBidAskAnswer(text) {
  const escaped = String(text || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]))
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^#{1,6}\s*(.+)$/gm, '<strong>$1</strong>')
}

function stateTagType(state) {
  if (state === 'COMPLETED') return 'success'
  if (['FAILED', 'TIMEOUT', 'CANCELLED'].includes(state)) return 'danger'
  if (state === 'WAITING_APPROVAL') return 'warning'
  if (state === 'RUNNING') return 'primary'
  return 'info'
}

function describeEvent(event) {
  if (!event) return ''
  if (event.type === 'TASK_STATE_CHANGED') {
    if (event.payload?.to === 'RUNNING') return '数字员工已开始执行…'
    return ''
  }
  if (event.type === 'AGENT_STEP_STARTED') {
    return event.payload?.name || event.payload?.data?.name || '正在执行任务步骤…'
  }
  if (event.type === 'TOOL_CALL_STARTED') {
    return `正在调用工具 ${event.payload?.toolName || ''}…`.replace(' …', '…')
  }
  if (event.type === 'TOOL_CALL_ENDED') {
    return `工具 ${event.payload?.toolName || ''} ${event.payload?.ok === false ? '调用失败' : '调用完成'}`
  }
  if (event.type === 'ERROR_RAISED') {
    return event.payload?.message || event.payload?.code || '任务执行异常'
  }
  return ''
}

function friendlyError(error, scene = 'generic') {
  if (error?.code === 'GW_UNREACHABLE' || error?.status === 502) {
    return scene === 'directory'
      ? '网关暂不可用，无法加载数字员工目录，请稍后重试。'
      : '网关暂不可用，请稍后重试。'
  }
  if (error?.status === 403) return error?.message || '当前账号无权执行该操作。'
  if (error?.status === 401) return '登录已失效，请重新登录。'
  return error?.message || '请求失败，请稍后重试。'
}

async function loadEmployees() {
  loading.value = true
  errorText.value = ''
  try {
    const data = await listDigitalEmployees()
    profiles.value = Array.isArray(data?.profiles) ? data.profiles : []
  } catch (error) {
    errorText.value = friendlyError(error, 'directory')
  } finally {
    loading.value = false
  }
}

function openEmployee(profile) {
  stopPolling()
  selected.value = profile
  question.value = ''
  task.value = null
  taskError.value = ''
  submitting.value = false
  canceling.value = false
  dialogVisible.value = true
}

function onDialogClosed() {
  stopPolling()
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
      const detail = await getTask(taskId)
      if (!task.value || task.value.taskId !== taskId) return
      task.value = detail
      taskError.value = ''
      if (TERMINAL_STATES.has(detail.state)) {
        stopPolling()
        if (detail.state === 'COMPLETED') ElMessage.success('任务已完成')
        return
      }
    } catch (error) {
      if (error?.status !== 404) {
        taskError.value = friendlyError(error)
      }
    }
    if (Date.now() - pollStartedAt > MAX_POLL_MS) {
      stopPolling()
      taskError.value = '任务执行时间较长，已暂停轮询；可关闭窗口后稍后在任务列表查看结果。'
      return
    }
    if (task.value && task.value.taskId === taskId) {
      pollTimer = setTimeout(tick, 1200)
    }
  }
  tick()
}

async function submitTask() {
  const text = question.value.trim()
  if (!text) {
    ElMessage.warning('请输入问题或任务要求')
    return
  }
  if (!runner.value || !selected.value || !session.user) return
  submitting.value = true
  taskError.value = ''
  task.value = null
  stopPolling()
  try {
    const user = session.user
    const profile = selected.value
    const generalTask = profile.family === 'solution' || profile.domain === 'general'
    const created = await createTask({
      tenantId: user.tenantId,
      // 行业方案数字员工属于通用域，不绑定招采项目
      ...(generalTask ? {} : { projectId: user.projectId }),
      taskType: taskTypeFor(profile),
      agentProfile: profile.agentProfile,
      clientRequestId: newRequestId(),
      input: { requirements: text },
      context: { approvalRequired: false },
    })
    task.value = {
      taskId: created.taskId,
      state: created.state || 'QUEUED',
      result: null,
      events: [],
      approvals: [],
    }
    taskError.value = ''
    await nextTick()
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
    const detail = await getTask(task.value.taskId)
    if (task.value && task.value.taskId === detail.taskId) {
      task.value = detail
      if (TERMINAL_STATES.has(detail.state)) stopPolling()
    }
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    canceling.value = false
  }
}

function applySkillsToProfiles(agentProfile, skills) {
  const summary = (Array.isArray(skills) ? skills : []).map((skill) => ({
    skillId: skill.skillId,
    dshName: skill.dshName,
    name: skill.name,
    description: skill.description,
    enabled: skill.enabled !== false,
    builtin: Boolean(skill.builtin),
    customized: Boolean(skill.customized),
  }))
  profiles.value = profiles.value.map((profile) =>
    profile.agentProfile === agentProfile ? { ...profile, skills: summary } : profile,
  )
  if (selected.value?.agentProfile === agentProfile) {
    selected.value = { ...selected.value, skills: summary }
  }
  if (skillPanelProfile.value?.agentProfile === agentProfile) {
    skillPanelProfile.value = { ...skillPanelProfile.value, skills: summary }
  }
}

function applySkillData(data) {
  const profile = skillPanelProfile.value
  if (!profile || !data) return
  if (Array.isArray(data.skills)) {
    skillList.value = data.skills
    applySkillsToProfiles(profile.agentProfile, data.skills)
  }
}

function supportsSkills(profile) {
  return Boolean(
    profile &&
      (profile.family === 'solution' ||
        profile.agentProfile === 'bid-ask' ||
        Array.isArray(profile.skills)),
  )
}

async function refreshSkillInsights() {
  const profile = skillPanelProfile.value
  if (!profile) return
  const agentProfile = profile.agentProfile
  skillVersionsLoading.value = true
  const [versionsResult, usageResult] = await Promise.allSettled([
    listSolutionSkillVersions(agentProfile),
    getSolutionSkillUsage(agentProfile),
  ])
  if (skillPanelProfile.value?.agentProfile !== agentProfile) return
  skillVersions.value =
    versionsResult.status === 'fulfilled' && Array.isArray(versionsResult.value?.versions)
      ? versionsResult.value.versions
      : []
  skillUsage.value =
    usageResult.status === 'fulfilled' && Array.isArray(usageResult.value?.usage)
      ? usageResult.value.usage
      : []
  skillVersionsLoading.value = false
}

async function openSkillMaintenance(profile) {
  if (!supportsSkills(profile)) return
  skillPanelProfile.value = profile
  skillList.value = []
  skillVersions.value = []
  skillUsage.value = []
  skillsError.value = ''
  skillsLoading.value = true
  skillPanelVisible.value = true
  try {
    const data = await listSolutionSkills(profile.agentProfile)
    applySkillData(data)
  } catch (error) {
    skillsError.value = friendlyError(error)
  } finally {
    skillsLoading.value = false
  }
  await refreshSkillInsights()
}

async function reloadSkills() {
  const profile = skillPanelProfile.value
  if (!profile) return
  skillsLoading.value = true
  skillsError.value = ''
  try {
    const data = await listSolutionSkills(profile.agentProfile)
    applySkillData(data)
  } catch (error) {
    skillsError.value = friendlyError(error)
  } finally {
    skillsLoading.value = false
  }
  await refreshSkillInsights()
}

function onSkillPanelClosed() {
  skillPanelProfile.value = null
  skillList.value = []
  skillVersions.value = []
  skillUsage.value = []
  skillsError.value = ''
  skillEditorVisible.value = false
  skillImportVisible.value = false
  skillImportText.value = ''
  skillImportError.value = ''
}

function openCreateSkill() {
  skillEditing.value = null
  skillFormErrors.value = {}
  skillForm.value = { ...EMPTY_SKILL_FORM }
  skillEditorVisible.value = true
}

function openEditSkill(skill) {
  skillEditing.value = skill
  skillFormErrors.value = {}
  skillForm.value = {
    dshName: skill.dshName || '',
    name: skill.name || '',
    description: skill.description || '',
    instructions: skill.instructions || '',
    enabled: skill.enabled !== false,
  }
  skillEditorVisible.value = true
}

function validateSkillForm() {
  const errors = {}
  const dshName = skillForm.value.dshName.trim()
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(dshName)) {
    errors.dshName = '调用名需为 kebab-case：小写字母、数字和单个连字符，例如 custom-check'
  }
  if (!skillForm.value.name.trim()) errors.name = '请填写技能名称'
  if (!skillForm.value.description.trim()) errors.description = '请填写技能描述，模型据此判断何时调用技能'
  if ((skillForm.value.instructions || '').length > 60000) {
    errors.instructions = '技能指令不能超过 60000 字符'
  }
  skillFormErrors.value = errors
  return Object.keys(errors).length === 0
}

async function saveSkill() {
  if (skillSaving.value || !skillPanelProfile.value) return
  if (!validateSkillForm()) return
  skillSaving.value = true
  const profile = skillPanelProfile.value
  const editing = skillEditing.value
  const payload = {
    dshName: skillForm.value.dshName.trim(),
    name: skillForm.value.name.trim(),
    description: skillForm.value.description.trim(),
    instructions: skillForm.value.instructions || '',
    enabled: skillForm.value.enabled !== false,
  }
  try {
    const data = editing
      ? await updateSolutionSkill(profile.agentProfile, editing.skillId, payload)
      : await createSolutionSkill(profile.agentProfile, payload)
    applySkillData(data)
    skillEditorVisible.value = false
    ElMessage.success(editing ? '技能已更新' : '自定义技能已新增')
    await refreshSkillInsights()
  } catch (error) {
    const message = friendlyError(error)
    skillFormErrors.value = { submit: message }
    ElMessage.error(message)
  } finally {
    skillSaving.value = false
  }
}

async function exportSkillPackage() {
  if (skillExporting.value || !skillPanelProfile.value) return
  skillExporting.value = true
  try {
    const data = await exportSolutionSkills(skillPanelProfile.value.agentProfile)
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    link.href = url
    link.download = `inloe-skills-${skillPanelProfile.value.agentProfile}-${stamp}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    ElMessage.success(`已导出 ${data.skills?.length ?? 0} 个技能`)
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    skillExporting.value = false
  }
}

function openImportSkills() {
  skillImportText.value = ''
  skillImportError.value = ''
  skillImportVisible.value = true
}

function onSkillImportFileChange(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    skillImportText.value = String(reader.result || '')
    skillImportError.value = ''
  }
  reader.onerror = () => {
    skillImportError.value = '读取文件失败，请重试或直接粘贴 JSON'
  }
  reader.readAsText(file)
  if (event.target) event.target.value = ''
}

async function submitImportSkills() {
  if (skillImporting.value || !skillPanelProfile.value) return
  let pkg
  try {
    pkg = JSON.parse(skillImportText.value)
  } catch {
    skillImportError.value = 'Skill 包不是合法的 JSON'
    return
  }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    skillImportError.value = 'Skill 包必须是 JSON 对象'
    return
  }
  skillImporting.value = true
  skillImportError.value = ''
  try {
    const data = await importSolutionSkills(skillPanelProfile.value.agentProfile, pkg)
    applySkillData(data)
    const summary = data.summary || {}
    ElMessage.success(
      `导入完成：新增 ${summary.created ?? 0}，更新 ${summary.updated ?? 0}，未变 ${summary.unchanged ?? 0}`,
    )
    skillImportVisible.value = false
    await refreshSkillInsights()
  } catch (error) {
    const message = friendlyError(error)
    skillImportError.value = message
    ElMessage.error(message)
  } finally {
    skillImporting.value = false
  }
}

async function restoreSkillVersion(version) {
  if (skillRestoringVersionId.value || !skillPanelProfile.value) return
  try {
    await ElMessageBox.confirm(
      `确认恢复到版本 #${version.id}（${skillVersionActionLabel(version.action)}，${formatTime(version.createdAt)}）？当前 Skill 配置将被该版本快照替换，并生成一条新的恢复记录。`,
      '恢复 Skill 版本',
      { type: 'warning', confirmButtonText: '恢复此版本', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  skillRestoringVersionId.value = version.id
  try {
    const data = await restoreSolutionSkillVersion(skillPanelProfile.value.agentProfile, version.id)
    applySkillData(data)
    ElMessage.success(`已恢复到版本 #${version.id}`)
    await refreshSkillInsights()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    skillRestoringVersionId.value = null
  }
}

async function toggleSkill(skill) {
  if (togglingSkillId.value || !skillPanelProfile.value) return
  togglingSkillId.value = skill.skillId
  try {
    const data = await updateSolutionSkill(skillPanelProfile.value.agentProfile, skill.skillId, {
      enabled: skill.enabled === false,
    })
    applySkillData(data)
    ElMessage.success(skill.enabled === false ? '技能已启用' : '技能已停用')
    await refreshSkillInsights()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    togglingSkillId.value = ''
  }
}

async function resetSkill(skill) {
  if (resettingSkillId.value || !skillPanelProfile.value) return
  try {
    await ElMessageBox.confirm(
      `确认将「${skill.name}」恢复为内置默认配置？当前的名称、描述、指令与启用状态修改将被清除。`,
      '恢复默认',
      { type: 'warning', confirmButtonText: '恢复默认', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  resettingSkillId.value = skill.skillId
  try {
    const data = await resetSolutionSkill(skillPanelProfile.value.agentProfile, skill.skillId)
    applySkillData(data)
    ElMessage.success('已恢复默认配置')
    await refreshSkillInsights()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    resettingSkillId.value = ''
  }
}

async function removeSkill(skill) {
  if (deletingSkillId.value || !skillPanelProfile.value) return
  try {
    await ElMessageBox.confirm(
      `确认删除自定义技能「${skill.name}」？删除后无法恢复；内置技能不受影响。`,
      '删除自定义技能',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  deletingSkillId.value = skill.skillId
  try {
    const data = await deleteSolutionSkill(skillPanelProfile.value.agentProfile, skill.skillId)
    applySkillData(data)
    ElMessage.success('自定义技能已删除')
    await refreshSkillInsights()
  } catch (error) {
    ElMessage.error(friendlyError(error))
  } finally {
    deletingSkillId.value = ''
  }
}

onMounted(loadEmployees)
onBeforeUnmount(stopPolling)
</script>

<template>
  <div class="agents-page">
    <div class="page-card hero-card">
      <div class="hero-copy">
        <div class="eyebrow">AGENT CATALOG</div>
        <h2>数字员工</h2>
        <p class="sub">
          网关能力目录实时同步 · 覆盖行业方案、标书审查与标准招采员工，可直接选择并提问。
        </p>
      </div>
      <div class="hero-side">
        <div class="hero-stats">
          <div class="stat">
            <b>{{ counts.all }}</b>
            <span>已注册</span>
          </div>
          <div class="stat">
            <b>{{ counts.solution }}</b>
            <span>行业方案</span>
          </div>
          <div class="stat">
            <b>{{ counts.bbmg }}</b>
            <span>标书审查</span>
          </div>
        </div>
        <el-button :loading="loading" @click="loadEmployees">刷新目录</el-button>
      </div>
    </div>

    <div class="page-card catalog-card">
      <div class="toolbar catalog-toolbar">
        <div class="family-tabs" role="tablist" aria-label="数字员工分组">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="family-tab"
            :class="{ active: activeFamily === tab.key }"
            role="tab"
            :aria-selected="activeFamily === tab.key"
            @click="activeFamily = tab.key"
          >
            {{ tab.label }} <span>{{ tab.count }}</span>
          </button>
        </div>
        <div class="spacer"></div>
        <el-input
          v-model="keyword"
          class="search-input"
          placeholder="搜索名称、行业、能力或 ID"
          clearable
        />
      </div>

      <div v-if="errorText" class="error-banner">
        <span>{{ errorText }}</span>
        <el-button link type="primary" @click="loadEmployees">重试</el-button>
      </div>

      <div v-if="loading" class="agent-grid">
        <div v-for="index in 6" :key="index" class="agent-card skeleton-card">
          <el-skeleton :rows="3" animated />
        </div>
      </div>

      <el-empty
        v-else-if="filteredProfiles.length === 0"
        :image-size="72"
        :description="keyword ? '没有匹配的数字员工，试试其他关键词' : '暂无数字员工'"
      />

      <div v-else class="agent-grid">
        <article
          v-for="profile in filteredProfiles"
          :key="profile.agentProfile"
          class="agent-card"
          tabindex="0"
          @click="openEmployee(profile)"
          @keydown.enter.prevent="openEmployee(profile)"
        >
          <div class="card-top">
            <div class="avatar" :style="accentStyle(profile)">{{ avatarText(profile) }}</div>
            <div class="title-wrap">
              <div class="title-row">
                <h3>{{ displayLabel(profile) }}</h3>
                <el-tag size="small" :type="familyMeta(profile).tag" effect="light">
                  {{ familyMeta(profile).short }}
                </el-tag>
              </div>
              <div class="code mono">{{ profile.agentProfile }}</div>
            </div>
          </div>

          <p class="desc">{{ displayDesc(profile) }}</p>

          <div class="meta-row">
            <el-tag v-if="profile.industry" size="small" effect="plain">{{ profile.industry }}</el-tag>
            <el-tag v-if="profile.difficulty" size="small" type="info" effect="plain">
              难度 {{ profile.difficulty }}
            </el-tag>
            <span v-if="profile.family !== 'solution' && !profile.industry" class="muted">
              {{ familyMeta(profile).desc }}
            </span>
          </div>

          <div v-if="profile.skills?.length" class="skill-list">
            <span
              v-for="skill in profile.skills.slice(0, 3)"
              :key="skill.skillId"
              class="skill-pill"
              :class="{ disabled: skill.enabled === false }"
            >
              {{ skill.name || skill.skillId }}
            </span>
            <span v-if="profile.skills.length > 3" class="skill-more">
              +{{ profile.skills.length - 3 }}
            </span>
          </div>
          <div v-else-if="profile.toolAllowlist?.length" class="skill-list">
            <span
              v-for="tool in profile.toolAllowlist.slice(0, 3)"
              :key="tool"
              class="skill-pill mono"
            >
              {{ tool }}
            </span>
            <span v-if="profile.toolAllowlist.length > 3" class="skill-more">
              +{{ profile.toolAllowlist.length - 3 }}
            </span>
          </div>

          <div class="card-foot">
            <span class="muted">
              {{
                profile.demoQuestions?.length
                  ? `${profile.demoQuestions.length} 个示例问题`
                  : profile.family === 'bbmg'
                    ? '标书审查环节'
                    : '支持任务发起'
              }}
            </span>
            <div class="foot-actions">
              <el-button link type="primary" @click.stop="openEmployee(profile)">查看详情</el-button>
              <el-button type="primary" size="small" @click.stop="openEmployee(profile)">立即使用</el-button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <el-dialog
      v-model="dialogVisible"
      width="min(860px, 94vw)"
      top="5vh"
      class="agent-dialog"
      append-to-body
      @closed="onDialogClosed"
    >
      <template #header>
        <div v-if="selected" class="dialog-head">
          <div class="avatar lg" :style="accentStyle(selected)">{{ avatarText(selected) }}</div>
          <div class="dialog-heading">
            <div class="dialog-title-row">
              <h3>{{ displayLabel(selected) }}</h3>
              <el-tag size="small" :type="familyMeta(selected).tag" effect="light">
                {{ familyMeta(selected).label }}
              </el-tag>
              <el-tag v-if="selected.difficulty" size="small" type="info" effect="plain">
                难度 {{ selected.difficulty }}
              </el-tag>
            </div>
            <div class="dialog-sub">
              {{ selected.industry || selected.role || '标准招采数字员工' }} ·
              <span class="mono">{{ selected.agentProfile }}</span>
              <template v-if="selected.family === 'solution' || selected.domain === 'general'">
                · 通用任务（不绑定招采项目）
              </template>
            </div>
          </div>
        </div>
      </template>

      <div v-if="selected" class="dialog-body">
        <p class="dialog-desc">{{ displayDesc(selected) }}</p>

        <div v-if="supportsSkills(selected)" class="detail-block">
          <div class="detail-block-head">
            <h4>Skills</h4>
            <template v-if="supportsSkills(selected)">
              <el-button
                v-if="admin"
                size="small"
                type="primary"
                plain
                @click="openSkillMaintenance(selected)"
              >
                维护 Skill
              </el-button>
              <span v-else class="muted">仅管理员可维护 Skill</span>
            </template>
          </div>
          <div v-if="selected.skills?.length" class="skill-list">
            <span
              v-for="skill in selected.skills"
              :key="skill.skillId"
              class="skill-pill wide"
              :class="{ disabled: skill.enabled === false }"
            >
              <b>{{ skill.name || skill.skillId }}</b>
              <el-tag v-if="skill.enabled === false" size="small" type="info" effect="plain">
                已停用
              </el-tag>
              <em v-if="skill.description">{{ skill.description }}</em>
            </span>
          </div>
          <div v-else class="muted">该数字员工暂无技能，可点击「维护 Skill」新增自定义技能。</div>
        </div>

        <div v-if="demoQuestions.length" class="detail-block">
          <h4>试试这些问题</h4>
          <div class="question-chips">
            <button
              v-for="item in demoQuestions"
              :key="item"
              type="button"
              class="question-chip"
              @click="question = item"
            >
              {{ item }}
            </button>
          </div>
        </div>

        <div v-if="!selected.family || selected.family !== 'solution'" class="detail-block">
          <h4>工具白名单</h4>
          <div class="skill-list">
            <span v-for="tool in selected.toolAllowlist || []" :key="tool" class="skill-pill mono">
              {{ tool }}
            </span>
          </div>
        </div>

        <div class="run-block">
          <div class="run-head">
            <h4>直接提问</h4>
            <span class="muted">任务由网关执行，结果实时回传</span>
          </div>
          <el-input
            v-model="question"
            type="textarea"
            :rows="3"
            maxlength="4000"
            show-word-limit
            :placeholder="runPlaceholder"
            :disabled="isActive || submitting"
          />
          <div class="run-actions">
            <span v-if="!runner" class="muted">当前账号为只读角色，仅提交人/管理员可发起任务</span>
            <div class="spacer"></div>
            <el-button
              v-if="isActive"
              type="danger"
              plain
              :loading="canceling"
              @click="cancelCurrentTask"
            >
              取消任务
            </el-button>
            <el-button
              type="primary"
              :loading="submitting"
              :disabled="!runner || isActive"
              @click="submitTask"
            >
              开始执行
            </el-button>
          </div>
        </div>

        <div v-if="taskError" class="error-banner">{{ taskError }}</div>

        <div v-if="task" class="task-panel">
          <div class="task-head">
            <div class="task-id-wrap">
              <span class="task-label">任务</span>
              <span class="mono task-id">{{ task.taskId }}</span>
            </div>
            <div class="task-head-actions">
              <a
                class="workbench-link"
                :href="`/workbench/tasks/${encodeURIComponent(task.taskId)}`"
                target="_blank"
                rel="noopener"
              >
                在业务工作台查看
              </a>
              <el-tag :type="stateTagType(task.state)" effect="dark">
                {{ taskStateLabel(task.state) }}
              </el-tag>
            </div>
          </div>

          <div v-if="isActive" class="task-progress">
            <span class="pulse-dot"></span>
            <span>{{ latestEventText || '任务执行中，正在等待数字员工返回结果…' }}</span>
          </div>

          <div v-if="task.errorCode" class="error-banner">错误码：{{ task.errorCode }}</div>
          <div v-if="task.state === 'WAITING_APPROVAL'" class="approval-hint">
            任务正在等待审批，请在审批入口处理后再查看结果。
          </div>

          <div v-if="task.state === 'COMPLETED' && task.result" class="result-block">
            <template v-if="hasSolutionView">
              <div class="result-status-row">
                <el-tag v-if="resultStatusLabel" :type="resultStatusType" effect="light">
                  结果状态：{{ resultStatusLabel }}
                </el-tag>
                <span v-if="envelope?.generatedBy?.runtime" class="muted">
                  runtime {{ envelope.generatedBy.runtime }} · model
                  {{ envelope.generatedBy.model || '—' }}
                </span>
              </div>

              <div v-if="resultData.summary" class="result-card summary-card">
                <h5>摘要</h5>
                <p>{{ resultData.summary }}</p>
              </div>
              <div v-if="resultData.decision" class="result-card">
                <h5>建议结论</h5>
                <p>{{ resultData.decision }}</p>
              </div>
              <div v-if="textList(resultData.next_steps).length" class="result-card">
                <h5>下一步</h5>
                <ol>
                  <li v-for="item in textList(resultData.next_steps)" :key="item">{{ item }}</li>
                </ol>
              </div>
              <div v-if="textList(resultData.risk_notes).length" class="result-card">
                <h5>风险提示</h5>
                <ul>
                  <li v-for="item in textList(resultData.risk_notes)" :key="item">{{ item }}</li>
                </ul>
              </div>
              <div v-if="textList(resultData.citations).length" class="result-card">
                <h5>引用来源</h5>
                <div class="citations">
                  <span
                    v-for="item in textList(resultData.citations)"
                    :key="citationText(item)"
                    class="citation-chip"
                  >
                    {{ citationText(item) }}
                  </span>
                </div>
              </div>
              <div v-if="resultIssues.length" class="result-card issues-card">
                <h5>问题与不确定项</h5>
                <ul>
                  <li v-for="issue in resultIssues" :key="`${issue.code}-${issue.message}`">
                    <b>{{ issue.code }}</b> {{ issue.message }}
                  </li>
                </ul>
              </div>
            </template>
            <template v-else-if="hasBidAskView">
              <div class="result-status-row">
                <el-tag :type="bidAskSource?.status === 'succeeded' ? 'success' : 'warning'" effect="light">
                  问数状态：{{ bidAskStatusLabel }}
                </el-tag>
                <span v-if="bidAskSource?.taskId" class="muted">任务 {{ bidAskSource.taskId }}</span>
                <span v-if="bidAskSource?.generatedBy?.runtime" class="muted">
                  runtime {{ bidAskSource.generatedBy.runtime }} · model
                  {{ bidAskSource.generatedBy.model || '—' }}
                </span>
              </div>

              <div class="result-card summary-card">
                <h5>回答</h5>
                <p v-if="bidAskAnswer" v-html="bidAskAnswerHtml"></p>
                <p v-else class="muted">模型未返回可读答案，请重试或换个问法。</p>
              </div>

              <div v-if="bidAskCitations.length" class="result-card">
                <h5>引用来源（{{ bidAskCitations.length }}）</h5>
                <div class="ask-citations">
                  <div
                    v-for="(cite, index) in bidAskCitations"
                    :key="`${cite.kind}-${cite.id}-${index}`"
                    class="ask-citation"
                  >
                    <div class="ask-citation-head">
                      <span class="citation-kind">{{ citationKindLabel(cite.kind) }}</span>
                      <span class="ask-citation-title">{{ cite.title || cite.id }}</span>
                      <el-tag v-if="cite.verified === true" type="success" size="small" effect="plain">
                        已核验
                      </el-tag>
                      <el-tag v-else-if="cite.verified === false" type="danger" size="small" effect="plain">
                        未通过核验
                      </el-tag>
                    </div>
                    <div v-if="cite.locator" class="ask-citation-locator">{{ cite.locator }}</div>
                    <blockquote v-if="cite.quote" class="ask-citation-quote">{{ cite.quote }}</blockquote>
                    <div class="ask-citation-id">ID：{{ cite.id }}</div>
                  </div>
                </div>
              </div>

              <div v-if="bidAskDataMeta.length" class="result-card">
                <h5>数据口径与时效</h5>
                <div v-for="(meta, index) in bidAskDataMeta" :key="`meta-${index}`" class="ask-meta">
                  <span v-for="entry in metaEntries(meta)" :key="entry.key" class="ask-meta-item">
                    <b>{{ entry.label }}</b> {{ entry.value }}
                  </span>
                </div>
              </div>

              <div v-if="bidAskUsedTools.length" class="result-card">
                <h5>调用工具（{{ bidAskUsedTools.length }}）</h5>
                <div class="citations">
                  <span v-for="tool in bidAskUsedTools" :key="tool" class="citation-chip tool-chip">
                    {{ tool }}
                  </span>
                </div>
              </div>

              <div v-if="bidAskLimits.length" class="result-card issues-card">
                <h5>口径与限制说明</h5>
                <ul>
                  <li v-for="(limit, index) in bidAskLimits" :key="`limit-${index}`">{{ limit }}</li>
                </ul>
              </div>
            </template>
            <pre v-else class="result-json">{{ prettyResult }}</pre>

            <details class="raw-json">
              <summary>查看原始结果 JSON</summary>
              <pre class="result-json">{{ prettyResult }}</pre>
            </details>
          </div>

          <div
            v-else-if="task.state === 'FAILED' || task.state === 'TIMEOUT'"
            class="muted task-footnote"
          >
            任务未成功完成，请根据错误码检查模型凭据或稍后重试。
          </div>
        </div>
      </div>
    </el-dialog>

    <el-drawer
      v-model="skillPanelVisible"
      :title="skillPanelTitle"
      size="min(760px, 96vw)"
      append-to-body
      class="skill-drawer"
      @closed="onSkillPanelClosed"
    >
      <div class="skill-maint">
        <div class="skill-maint-head">
          <div class="skill-maint-hint">
            内置技能保留不可删除，可编辑、停用或恢复默认。停用后不会注入该数字员工的技能目录与提示词；
            启用后模型回答问题时可按调用名调用 skill 工具加载。
            <span v-if="skillPanelProfile?.templateId" class="mono">
              {{
                skillPanelProfile.family === 'solution' ? '方案模板' : '技能配置'
              }}
              {{ skillPanelProfile.templateId }}
            </span>
            <span class="skill-usage-summary">模型累计加载 {{ skillUsageTotal }} 次（含历史统计）</span>
          </div>
          <div class="skill-maint-tools">
            <el-button
              size="small"
              plain
              :loading="skillExporting"
              @click="exportSkillPackage"
            >
              导出 Skill 包
            </el-button>
            <el-button v-if="admin" size="small" plain @click="openImportSkills">导入 Skill 包</el-button>
            <el-button type="primary" size="small" @click="openCreateSkill">新增自定义技能</el-button>
          </div>
        </div>

        <div v-if="skillsError" class="error-banner">
          <span>{{ skillsError }}</span>
          <el-button link type="primary" @click="reloadSkills">重试</el-button>
        </div>

        <div v-if="skillsLoading" class="skill-admin-list">
          <div v-for="index in 3" :key="index" class="skill-admin-card">
            <el-skeleton :rows="3" animated />
          </div>
        </div>

        <el-empty
          v-else-if="skillList.length === 0"
          :image-size="64"
          description="暂无技能，可新增自定义技能"
        />

        <div v-else class="skill-admin-list">
          <article
            v-for="skill in skillList"
            :key="skill.skillId"
            class="skill-admin-card"
            :class="{ disabled: skill.enabled === false }"
          >
            <div class="skill-admin-top">
              <div class="skill-admin-title">
                <b>{{ skill.name }}</b>
                <el-tag v-if="skill.builtin" size="small" effect="plain">内置</el-tag>
                <el-tag v-else size="small" type="success" effect="plain">自定义</el-tag>
                <el-tag v-if="skill.customized" size="small" type="warning" effect="plain">
                  已修改
                </el-tag>
                <el-tag v-if="skill.enabled === false" size="small" type="info" effect="dark">
                  已停用
                </el-tag>
              </div>
              <span class="mono skill-call-name">{{ skill.dshName }}</span>
            </div>
            <p class="skill-admin-desc">{{ skill.description }}</p>
            <details v-if="skill.instructions" class="raw-json">
              <summary>查看技能指令</summary>
              <pre class="result-json">{{ skill.instructions }}</pre>
            </details>
            <div class="skill-admin-meta muted">
              skillId：{{ skill.skillId }}
              <span v-if="skill.updatedBy"> · 最近维护 {{ skill.updatedBy }}</span>
              <span v-if="skill.updatedAt"> · {{ skill.updatedAt }}</span>
              <span class="skill-usage-meta">
                ·
                <template v-if="skillUsageFor(skill.skillId)">
                  模型加载 {{ skillUsageFor(skill.skillId).usageCount }} 次，最近
                  {{ formatTime(skillUsageFor(skill.skillId).lastUsedAt) }}
                </template>
                <template v-else>尚未被模型加载</template>
              </span>
            </div>
            <div class="skill-admin-actions">
              <el-button size="small" @click="openEditSkill(skill)">编辑</el-button>
              <el-button
                size="small"
                :type="skill.enabled === false ? 'success' : 'warning'"
                plain
                :loading="togglingSkillId === skill.skillId"
                @click="toggleSkill(skill)"
              >
                {{ skill.enabled === false ? '启用' : '停用' }}
              </el-button>
              <el-button
                v-if="skill.builtin"
                size="small"
                plain
                :disabled="!skill.customized"
                :loading="resettingSkillId === skill.skillId"
                @click="resetSkill(skill)"
              >
                恢复默认
              </el-button>
              <el-button
                v-else
                size="small"
                type="danger"
                plain
                :loading="deletingSkillId === skill.skillId"
                @click="removeSkill(skill)"
              >
                删除
              </el-button>
            </div>
          </article>
        </div>

        <section class="skill-history">
          <div class="skill-history-head">
            <div>
              <b>版本历史</b>
              <span class="muted">每次保存、导入或恢复都会生成快照，可回滚到历史版本</span>
            </div>
            <el-button link type="primary" :loading="skillVersionsLoading" @click="refreshSkillInsights">
              刷新
            </el-button>
          </div>
          <div v-if="skillVersions.length === 0 && !skillVersionsLoading" class="muted skill-history-empty">
            暂无版本记录（首次保存、导入或恢复后生成）
          </div>
          <div v-else class="skill-history-list">
            <article
              v-for="(version, index) in skillVersions"
              :key="version.id"
              class="skill-version-row"
            >
              <div class="skill-version-main">
                <span class="mono">#{{ version.id }}</span>
                <el-tag size="small" effect="plain">{{ skillVersionActionLabel(version.action) }}</el-tag>
                <el-tag v-if="index === 0" size="small" type="success" effect="plain">当前</el-tag>
                <span class="muted">
                  {{ formatTime(version.createdAt) }} · {{ version.skillCount }} 项覆盖/自定义 ·
                  {{ version.actor || '系统' }}
                </span>
              </div>
              <div v-if="version.note" class="skill-version-note muted">{{ version.note }}</div>
              <div v-if="admin && index !== 0" class="skill-version-actions">
                <el-button
                  size="small"
                  plain
                  :loading="skillRestoringVersionId === version.id"
                  @click="restoreSkillVersion(version)"
                >
                  恢复此版本
                </el-button>
              </div>
            </article>
          </div>
        </section>
      </div>
    </el-drawer>

    <el-dialog
      v-model="skillEditorVisible"
      width="min(700px, 94vw)"
      top="6vh"
      append-to-body
      :title="skillEditing ? '编辑技能' : '新增自定义技能'"
    >
      <el-form label-position="top" class="skill-form" @submit.prevent>
        <el-form-item label="调用名（DSH skill 名称）" :error="skillFormErrors.dshName">
          <el-input
            v-model.trim="skillForm.dshName"
            :disabled="Boolean(skillEditing?.builtin)"
            maxlength="64"
            placeholder="例如 custom-check"
            class="mono"
          />
          <div class="muted form-hint">
            只能使用小写字母、数字和单个连字符（kebab-case）。模型调用 skill 工具时按该名称加载技能；
            <template v-if="skillEditing?.builtin">内置技能调用名不可修改。</template>
            <template v-else>自定义技能创建后如需改名，保存时会同步更新调用名。</template>
          </div>
        </el-form-item>
        <el-form-item label="技能名称" :error="skillFormErrors.name">
          <el-input v-model.trim="skillForm.name" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="技能描述" :error="skillFormErrors.description">
          <el-input
            v-model="skillForm.description"
            type="textarea"
            :rows="2"
            maxlength="1000"
            show-word-limit
            placeholder="说明技能用途与适用场景，模型据此判断何时调用。"
          />
        </el-form-item>
        <el-form-item label="技能指令（SKILL.md 正文，Markdown）" :error="skillFormErrors.instructions">
          <el-input
            v-model="skillForm.instructions"
            type="textarea"
            :rows="12"
            maxlength="60000"
            show-word-limit
            placeholder="留空则使用默认指令；可写明输入要求、处理步骤、输出格式与风险边界。"
          />
        </el-form-item>
        <el-form-item label="启用状态">
          <el-switch v-model="skillForm.enabled" active-text="启用" inactive-text="停用" />
        </el-form-item>
        <div v-if="skillFormErrors.submit" class="error-banner">{{ skillFormErrors.submit }}</div>
      </el-form>
      <template #footer>
        <div class="skill-form-footer">
          <el-button @click="skillEditorVisible = false">取消</el-button>
          <el-button type="primary" :loading="skillSaving" @click="saveSkill">保存</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="skillImportVisible"
      width="min(720px, 94vw)"
      top="6vh"
      append-to-body
      title="导入 Skill 包"
    >
      <div class="skill-import">
        <p class="muted skill-import-hint">
          支持导出生成的 inloe-skill-package/1.0 JSON。按技能标识/调用名合并：内置技能只更新覆盖配置且不可改名，
          自定义技能可新增或更新，未出现在包内的现有技能保持不变；每次导入都会生成新的版本快照。
        </p>
        <input type="file" accept=".json,application/json" @change="onSkillImportFileChange" />
        <el-input
          v-model="skillImportText"
          type="textarea"
          :rows="14"
          placeholder="粘贴 Skill 包 JSON，或选择 JSON 文件"
          class="mono"
        />
        <div v-if="skillImportError" class="error-banner">{{ skillImportError }}</div>
      </div>
      <template #footer>
        <div class="skill-form-footer">
          <el-button @click="skillImportVisible = false">取消</el-button>
          <el-button
            type="primary"
            :loading="skillImporting"
            :disabled="!skillImportText.trim()"
            @click="submitImportSkills"
          >
            导入并合并
          </el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.agents-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.hero-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  background:
    radial-gradient(circle at 92% 12%, rgba(15,17,21,0.06), transparent 34%),
    linear-gradient(135deg, #ffffff 0%, #F9FAFB 100%);
}

.eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 1.6px;
  color: var(--el-color-primary);
  margin-bottom: 4px;
}

.hero-copy h2 {
  margin: 0;
  font-size: 21px;
  letter-spacing: -0.3px;
}

.hero-copy .sub {
  margin: 6px 0 0;
  color: var(--ink2);
  font-size: 12.5px;
}

.hero-side {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-shrink: 0;
}

.hero-stats {
  display: flex;
  gap: 14px;
}

.stat {
  min-width: 66px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.8);
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stat b {
  font-size: 18px;
  line-height: 1.1;
  color: var(--ink);
}

.stat span {
  font-size: 11px;
  color: var(--ink3);
}

.catalog-toolbar {
  margin-bottom: 14px;
}

.family-tabs {
  display: inline-flex;
  padding: 4px;
  gap: 2px;
  border-radius: 10px;
  background: #F1F3F5;
  border: 1px solid #E2E7F0;
}

.family-tab {
  border: none;
  background: transparent;
  color: var(--ink2);
  font-size: 13px;
  font-weight: 500;
  padding: 7px 12px;
  border-radius: 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}

.family-tab span {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(100, 116, 139, 0.14);
  color: var(--ink3);
}

.family-tab:hover {
  color: var(--ink);
}

.family-tab.active {
  background: #fff;
  color: var(--el-color-primary);
  box-shadow: 0 2px 6px rgba(15,17,21,0.06);
}

.family-tab.active span {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.search-input {
  width: 260px;
}

.agent-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(292px, 1fr));
  gap: 14px;
}

.agent-card {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 16px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 10px;
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}

.agent-card:hover,
.agent-card:focus-visible {
  border-color: #D7DCE3;
  box-shadow: 0 10px 26px rgba(15,17,21,0.06);
  transform: translateY(-1px);
  outline: none;
}

.skeleton-card {
  cursor: default;
  min-height: 176px;
}

.skeleton-card:hover {
  transform: none;
  box-shadow: none;
  border-color: var(--line);
}

.card-top {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.avatar {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-weight: 700;
  font-size: 17px;
  flex-shrink: 0;
  box-shadow: 0 6px 14px rgba(15, 23, 42, 0.14);
}

.avatar.lg {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  font-size: 19px;
}

.title-wrap {
  min-width: 0;
  flex: 1;
}

.title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.title-row h3 {
  margin: 0;
  font-size: 15px;
  letter-spacing: -0.1px;
}

.code {
  margin-top: 3px;
  color: var(--ink3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.desc {
  margin: 0;
  color: var(--ink2);
  font-size: 12.5px;
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 40px;
}

.meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.skill-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.skill-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #F9FAFB;
  border: 1px solid #E2E7F0;
  color: #3A3D42;
  font-size: 11.5px;
  line-height: 1.45;
}

.skill-pill.disabled {
  opacity: 0.62;
  background: #F9FAFB;
  border-style: dashed;
}

.detail-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.detail-block-head h4 {
  margin: 0;
}

.skill-maint {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skill-maint-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.skill-maint-hint {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ink2);
  font-size: 12.5px;
  line-height: 1.65;
}

.skill-maint-tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.skill-usage-summary {
  font-size: 11.5px;
  color: var(--ink3);
}

.skill-usage-meta {
  color: #0f766e;
}

.skill-history {
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 12px;
  background: #FFFFFF;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skill-history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.skill-history-head > div {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.skill-history-head b {
  font-size: 13px;
  color: var(--ink);
}

.skill-history-head .muted {
  font-size: 11.5px;
}

.skill-history-empty {
  font-size: 12px;
}

.skill-history-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow: auto;
}

.skill-version-row {
  border: 1px solid #E2E7F0;
  border-radius: 9px;
  padding: 8px 10px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.skill-version-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
}

.skill-version-main .mono {
  font-weight: 600;
  color: var(--ink);
}

.skill-version-note {
  font-size: 11.5px;
  line-height: 1.5;
}

.skill-version-actions {
  display: flex;
  justify-content: flex-end;
}

.skill-import {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skill-import-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.65;
}

.skill-admin-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skill-admin-card {
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 12px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skill-admin-card.disabled {
  background: #F9FAFB;
}

.skill-admin-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.skill-admin-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.skill-admin-title b {
  font-size: 13.5px;
  color: var(--ink);
}

.skill-call-name {
  font-size: 11.5px;
  color: #0F1115;
  background: #EBEEF2;
  border: 1px solid #EBEEF2;
  border-radius: 6px;
  padding: 2px 7px;
}

.skill-admin-desc {
  margin: 0;
  color: var(--ink2);
  font-size: 12.5px;
  line-height: 1.65;
  white-space: pre-wrap;
}

.skill-admin-meta {
  font-size: 11.5px;
  word-break: break-all;
}

.skill-admin-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.skill-form .el-form-item {
  margin-bottom: 14px;
}

.form-hint {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.55;
}

.skill-form-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.skill-pill.wide {
  padding: 6px 10px;
}

.skill-pill.wide b {
  font-size: 12px;
  color: var(--ink);
  font-weight: 600;
}

.skill-pill.wide em {
  color: var(--ink3);
  font-style: normal;
  font-size: 11.5px;
}

.skill-more {
  padding: 3px 6px;
  font-size: 11.5px;
  color: var(--ink3);
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px dashed #E2E7F0;
}

.foot-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid #fecaca;
  background: #fff7f7;
  color: #b91c1c;
  border-radius: 9px;
  padding: 10px 12px;
  font-size: 12.5px;
  margin-bottom: 12px;
}

.dialog-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-right: 26px;
}

.dialog-heading {
  min-width: 0;
}

.dialog-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dialog-title-row h3 {
  margin: 0;
  font-size: 17px;
  letter-spacing: -0.2px;
}

.dialog-sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink3);
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dialog-desc {
  margin: 0;
  color: var(--ink2);
  line-height: 1.7;
  font-size: 13px;
}

.detail-block h4,
.run-block h4 {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--ink);
  letter-spacing: -0.1px;
}

.question-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.question-chip {
  border: 1px solid #EBEEF2;
  background: #F9FAFB;
  color: #0F1115;
  border-radius: 999px;
  padding: 5px 11px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.question-chip:hover {
  background: #EBEEF2;
  border-color: #D7DCE3;
}

.run-block {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px;
  background: #FFFFFF;
}

.run-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.run-head h4 {
  margin: 0;
}

.run-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.run-actions .spacer {
  flex: 1;
}

.task-panel {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px;
  background: #fff;
}

.task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.task-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.workbench-link {
  font-size: 12px;
  color: #0F1115;
  text-decoration: none;
  white-space: nowrap;
}

.workbench-link:hover {
  text-decoration: underline;
}

.task-id-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.task-label {
  font-size: 12px;
  color: var(--ink3);
}

.task-id {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  background: #f4f8ff;
  color: #0F1115;
  font-size: 12.5px;
}

.pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #0F1115;
  box-shadow: 0 0 0 0 rgba(15,17,21,0.16);
  animation: pulse 1.4s infinite;
  flex-shrink: 0;
}

@keyframes pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(15,17,21,0.16);
  }
  70% {
    box-shadow: 0 0 0 7px rgba(15,17,21,0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(15,17,21,0);
  }
}

.approval-hint {
  margin-top: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  background: #fff9ec;
  border: 1px solid #fde7b0;
  color: #92400e;
  font-size: 12.5px;
}

.task-footnote {
  margin-top: 10px;
}

.result-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}

.result-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.result-card {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 11px 12px;
  background: #FFFFFF;
}

.result-card.summary-card {
  background: #f4f8ff;
  border-color: #EBEEF2;
}

.result-card.issues-card {
  background: #fffaf2;
  border-color: #fde7b0;
}

.result-card h5 {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--ink3);
  font-weight: 600;
  letter-spacing: 0.2px;
}

.result-card p {
  margin: 0;
  white-space: pre-wrap;
  line-height: 1.7;
  color: #0F1115;
  font-size: 13px;
}

.result-card ol,
.result-card ul {
  margin: 0;
  padding-left: 18px;
  color: #0F1115;
  font-size: 13px;
  line-height: 1.75;
}

.result-card li + li {
  margin-top: 4px;
}

.citations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.citation-chip {
  font-size: 12px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #EBEEF2;
  color: #0F1115;
  border: 1px solid #EBEEF2;
}

.result-json {
  margin: 0;
  padding: 12px;
  border-radius: 9px;
  background: #0F1115;
  color: #e2e8f0;
  font-size: 11.5px;
  line-height: 1.6;
  overflow: auto;
  max-height: 300px;
  white-space: pre-wrap;
  word-break: break-word;
}

.raw-json summary {
  cursor: pointer;
  color: var(--ink3);
  font-size: 12px;
  margin-top: 4px;
}

.raw-json .result-json {
  margin-top: 8px;
}

.ask-citations {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ask-citation {
  border: 1px solid #E2E7F0;
  border-radius: 8px;
  padding: 8px 10px;
  background: #fff;
}

.ask-citation-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.citation-kind {
  font-size: 11.5px;
  padding: 2px 7px;
  border-radius: 999px;
  background: #EBEEF2;
  color: #0F1115;
  border: 1px solid #EBEEF2;
}

.ask-citation-title {
  font-size: 13px;
  font-weight: 600;
  color: #0F1115;
}

.ask-citation-locator {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink3);
}

.ask-citation-quote {
  margin: 6px 0 0;
  padding: 6px 9px;
  border-left: 3px solid #D7DCE3;
  border-radius: 0 6px 6px 0;
  background: #F9FAFB;
  font-size: 12.5px;
  line-height: 1.65;
  color: #3A3D42;
  white-space: pre-wrap;
}

.ask-citation-id {
  margin-top: 5px;
  font-size: 11.5px;
  color: #81858C;
  word-break: break-all;
}

.ask-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ask-meta + .ask-meta {
  margin-top: 6px;
}

.ask-meta-item {
  font-size: 12px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #F1F3F5;
  color: #3A3D42;
}

.tool-chip {
  background: #f0fdf4;
  color: #166534;
  border-color: #bbf7d0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

@media (max-width: 860px) {
  .hero-card {
    flex-direction: column;
    align-items: flex-start;
  }

  .hero-side {
    width: 100%;
    justify-content: space-between;
    flex-wrap: wrap;
  }

  .catalog-toolbar {
    align-items: stretch;
  }

  .family-tabs {
    width: 100%;
    overflow-x: auto;
  }

  .search-input {
    width: 100%;
  }

  .catalog-toolbar .spacer {
    display: none;
  }
}
</style>
