/**
 * INLOE 业务 API 客户端：会话 Cookie + CSRF，经 Vite 代理同源访问。
 */
import { beginFeedback } from './feedback'

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || '请求失败')
    this.status = status
    this.code = code
  }
}

let csrf = null
let cachedUser = null

async function parseError(res) {
  try {
    const body = await res.json()
    if (body && body.error) {
      return new ApiError(res.status, body.error.code, body.error.message)
    }
    if (body && (body.code || body.message)) {
      return new ApiError(res.status, body.code || `HTTP_${res.status}`, body.message || res.statusText)
    }
  } catch {
    // 非 JSON（如 CSRF 拒绝的纯文本 403）
  }
  return new ApiError(res.status, `HTTP_${res.status}`, res.statusText || '请求失败')
}

async function ensureCsrf(force = false) {
  if (csrf && !force) return csrf
  const res = await fetch('/api/auth/csrf', { credentials: 'include' })
  if (!res.ok) throw await parseError(res)
  csrf = await res.json()
  return csrf
}

export async function request(method, url, body) {
  const endFeedback = beginFeedback(method, url)
  try { return await requestInner(method, url, body) } finally { endFeedback() }
}
async function requestInner(method, url, body) {
  const headers = { Accept: 'application/json' }
  const opts = { method, credentials: 'include', headers }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  if (method !== 'GET') {
    const token = await ensureCsrf()
    headers[token.headerName] = token.token
  }
  let res = await fetch(url, opts)
  if (res.status === 403 && method !== 'GET' && !isJson(res)) {
    // 会话刷新导致令牌失效：取新令牌重试一次
    const token = await ensureCsrf(true)
    headers[token.headerName] = token.token
    res = await fetch(url, opts)
  }
  if (res.status === 401) {
    cachedUser = null
    throw new ApiError(401, 'AUTH_REQUIRED', '请先登录')
  }
  if (!res.ok) throw await parseError(res)
  if (res.status === 204) return null
  return isJson(res) ? res.json() : res.text()
}

function isJson(res) {
  return (res.headers.get('Content-Type') || '').includes('application/json')
}

/** multipart 上传（文件字段名 file）：同源 Cookie + CSRF，响应同 request 的 JSON 口径。 */
export async function requestForm(url, formData) {
  const endFeedback = beginFeedback('POST', url)
  try { return await requestFormInner(url, formData) } finally { endFeedback() }
}
async function requestFormInner(url, formData) {
  const token = await ensureCsrf()
  const headers = { Accept: 'application/json', [token.headerName]: token.token }
  let res = await fetch(url, { method: 'POST', credentials: 'include', headers, body: formData })
  if (res.status === 403 && !isJson(res)) {
    const fresh = await ensureCsrf(true)
    headers[fresh.headerName] = fresh.token
    res = await fetch(url, { method: 'POST', credentials: 'include', headers, body: formData })
  }
  if (res.status === 401) {
    cachedUser = null
    throw new ApiError(401, 'AUTH_REQUIRED', '请先登录')
  }
  if (!res.ok) throw await parseError(res)
  if (res.status === 204) return null
  return isJson(res) ? res.json() : res.text()
}

export async function login(username, password) {
  cachedUser = await request('POST', '/api/auth/login', { username, password })
  return cachedUser
}

export async function logout() {
  try {
    await request('POST', '/logout')
  } finally {
    cachedUser = null
    csrf = null
  }
}

export async function currentUser() {
  if (cachedUser) return cachedUser
  cachedUser = await request('GET', '/api/auth/me')
  return cachedUser
}

export function forgetUser() {
  cachedUser = null
}

export function isAdmin(user) {
  return user && user.role === 'ADMIN'
}

export function isReviewer(user) {
  return user && (user.role === 'ADMIN' || user.role === 'APPROVER')
}

export function isAnalyst(user) {
  return user && (user.role === 'ADMIN' || user.role === 'ANALYST')
}

export function canRunTask(user) {
  return user && (user.role === 'ADMIN' || user.role === 'SUBMITTER')
}

// ---------- 标注清单 ----------

function qs(params) {
  const search = new URLSearchParams()
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.append(k, v)
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

export function listProfiles(params) {
  return request('GET', `/api/annotations${qs(params)}`)
}

export function getProfile(profileId) {
  return request('GET', `/api/annotations/${encodeURIComponent(profileId)}`)
}

export function createProfile(body) {
  return request('POST', '/api/annotations', body)
}

export function updateProfile(profileId, body) {
  return request('PUT', `/api/annotations/${encodeURIComponent(profileId)}`, body)
}

export function patchProfileStatus(profileId, status) {
  return request(
    'PATCH',
    `/api/annotations/${encodeURIComponent(profileId)}/status`,
    { status },
  )
}

export function replaceItems(profileId, items) {
  return request('PUT', `/api/annotations/${encodeURIComponent(profileId)}/items`, { items })
}

export function publishProfile(profileId, changeNote) {
  return request('POST', `/api/annotations/${encodeURIComponent(profileId)}/publish`, {
    changeNote,
  })
}

export function listVersions(profileId) {
  return request('GET', `/api/annotations/${encodeURIComponent(profileId)}/versions`)
}

export function getVersion(profileId, versionNo) {
  return request(
    'GET',
    `/api/annotations/${encodeURIComponent(profileId)}/versions/${versionNo}`,
  )
}

export function restoreVersion(profileId, versionNo) {
  return request(
    'POST',
    `/api/annotations/${encodeURIComponent(profileId)}/versions/${versionNo}/restore`,
  )
}

export function reviewVersion(profileId, versionNo, approve, comment) {
  return request(
    'POST',
    `/api/annotations/${encodeURIComponent(profileId)}/versions/${versionNo}/${
      approve ? 'approve' : 'reject'
    }`,
    { comment },
  )
}

export function importProfile(body) {
  return request('POST', '/api/annotations/import', body)
}

export function setDefaultProfile(profileId) {
  return request('POST', `/api/annotations/${encodeURIComponent(profileId)}/default`)
}

export function clearDefaultProfile(profileId) {
  return request('DELETE', `/api/annotations/${encodeURIComponent(profileId)}/default`)
}

export function getProjectBinding(projectId) {
  return request('GET', `/api/annotations/project-bindings/${encodeURIComponent(projectId)}`)
}

export function setProjectBinding(projectId, profileId) {
  return request(
    'PUT',
    `/api/annotations/project-bindings/${encodeURIComponent(projectId)}`,
    { profileId },
  )
}

export function clearProjectBinding(projectId) {
  return request(
    'DELETE',
    `/api/annotations/project-bindings/${encodeURIComponent(projectId)}`,
  )
}

// ---------- 任务与覆盖率 ----------

export function listTasks(params) {
  return request('GET', `/api/tasks${qs(params)}`)
}

export function createTask(body) {
  return request('POST', '/api/tasks', body)
}

export function getTask(taskId) {
  return request('GET', `/api/tasks/${encodeURIComponent(taskId)}`)
}

export function cancelTask(taskId) {
  return request('POST', `/api/tasks/${encodeURIComponent(taskId)}/cancel`)
}

export function approveTask(taskId, body) {
  return request('POST', `/api/tasks/${encodeURIComponent(taskId)}/approve`, body)
}

// ---------- 应用工坊 ----------

export function listApps(params) {
  return request('GET', `/api/apps${qs(params)}`)
}

export function getApp(appId) {
  return request('GET', `/api/apps/${encodeURIComponent(appId)}`)
}

export function deployApp(appId, body) {
  return request('POST', `/api/apps/${encodeURIComponent(appId)}/deploy`, body || {})
}

export function rollbackApp(appId, version) {
  return request('POST', `/api/apps/${encodeURIComponent(appId)}/rollback`, { version })
}

export function stopApp(appId) {
  return request('POST', `/api/apps/${encodeURIComponent(appId)}/stop`)
}

export function restartApp(appId) {
  return request('POST', `/api/apps/${encodeURIComponent(appId)}/restart`)
}

export function deleteApp(appId) {
  return request('DELETE', `/api/apps/${encodeURIComponent(appId)}`)
}

export function saveAppAccess(appId, body) {
  return request('PUT', `/api/apps/${encodeURIComponent(appId)}/access`, body)
}

export function getAppLogs(appId, tail = 200) {
  return request('GET', `/api/apps/${encodeURIComponent(appId)}/logs?tail=${encodeURIComponent(tail)}`)
}

export function setAppBindings(appId, agents) {
  return request('PUT', `/api/apps/${encodeURIComponent(appId)}/bindings`, { agents })
}

// ---------- 数字员工 ----------

export function listDigitalEmployees() {
  return request('GET', '/api/digital-employees')
}

export function listSolutionSkills(agentProfile) {
  return request('GET', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills`)
}

export function createSolutionSkill(agentProfile, body) {
  return request('POST', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills`, body)
}

export function updateSolutionSkill(agentProfile, skillId, body) {
  return request(
    'PUT',
    `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/${encodeURIComponent(skillId)}`,
    body,
  )
}

export function resetSolutionSkill(agentProfile, skillId) {
  return request(
    'POST',
    `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/${encodeURIComponent(skillId)}/reset`,
  )
}

export function deleteSolutionSkill(agentProfile, skillId) {
  return request(
    'DELETE',
    `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/${encodeURIComponent(skillId)}`,
  )
}

export function exportSolutionSkills(agentProfile) {
  return request('GET', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/export`)
}

export function importSolutionSkills(agentProfile, packageBody) {
  return request('POST', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/import`, packageBody)
}

export function listSolutionSkillVersions(agentProfile) {
  return request('GET', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/versions`)
}

export function restoreSolutionSkillVersion(agentProfile, versionId) {
  return request(
    'POST',
    `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/versions/${encodeURIComponent(versionId)}/restore`,
  )
}

export function getSolutionSkillUsage(agentProfile) {
  return request('GET', `/api/digital-employees/${encodeURIComponent(agentProfile)}/skills/usage`)
}

// ---------- 千帆知识库 ----------

export function listKnowledgeBases(params) {
  return request('GET', `/api/knowledge-bases${qs(params)}`)
}

export function queryKnowledgeBase(body) {
  return request('POST', '/api/knowledge-bases/query', body)
}

// ---------- 视频知识 ----------

export function listVideos(params) {
  return request('GET', `/api/videos${qs(params)}`)
}

export function getVideo(assetId) {
  return request('GET', `/api/videos/${encodeURIComponent(assetId)}`)
}

export function presignVideoUpload(body) {
  return request('POST', '/api/videos/uploads', body)
}

export function completeVideoUpload(assetId) {
  return request('POST', `/api/videos/${encodeURIComponent(assetId)}/complete`)
}

export function reprocessVideo(assetId) {
  return request('POST', `/api/videos/${encodeURIComponent(assetId)}/reprocess`)
}

export function deleteVideo(assetId) {
  return request('DELETE', `/api/videos/${encodeURIComponent(assetId)}`)
}

export function searchVideos(params) {
  return request('GET', `/api/videos/search${qs(params)}`)
}

export function saveVideoAnalysis(assetId, body) {
  return request('PUT', `/api/videos/${encodeURIComponent(assetId)}/analysis`, body)
}

export function confirmVideoAnalysis(assetId, body) {
  return request('POST', `/api/videos/${encodeURIComponent(assetId)}/analysis/confirm`, body)
}

export function kbSyncVideo(assetId, body) {
  return request('POST', `/api/videos/${encodeURIComponent(assetId)}/kb-sync`, body)
}

export function downloadVideoKbSync(assetId, syncId) {
  return download(
    `/api/videos/${encodeURIComponent(assetId)}/kb-sync/${encodeURIComponent(syncId)}`,
  )
}

export function askVideo(assetId, body) {
  return request('POST', `/api/videos/${encodeURIComponent(assetId)}/qa`, body)
}

// ---------- 用户管理与审计 ----------

export function listAdminUsers() {
  return request('GET', '/api/admin/users')
}

export function createAdminUser(body) {
  return request('POST', '/api/admin/users', body)
}

export function updateAdminUser(userId, body) {
  return request('PUT', `/api/admin/users/${encodeURIComponent(userId)}`, body)
}

export function updateAdminUserStatus(userId, status) {
  return request('POST', `/api/admin/users/${encodeURIComponent(userId)}/status`, { status })
}

// ---------- 组织管理 ----------

export function listAdminOrgs() {
  return request('GET', '/api/admin/orgs')
}

export function createAdminOrg(body) {
  return request('POST', '/api/admin/orgs', body)
}

export function updateAdminOrg(orgId, body) {
  return request('PUT', `/api/admin/orgs/${encodeURIComponent(orgId)}`, body)
}

export function deleteAdminOrg(orgId) {
  return request('DELETE', `/api/admin/orgs/${encodeURIComponent(orgId)}`)
}

// ---------- 模型配置 ----------

export function listModelProviders() {
  return request('GET', '/api/model-providers')
}

export function saveModelProvider(providerId, body) {
  return request('PUT', `/api/model-providers/${encodeURIComponent(providerId)}`, body)
}

export function deleteModelProvider(providerId) {
  return request('DELETE', `/api/model-providers/${encodeURIComponent(providerId)}`)
}

export function setDefaultModelProvider(providerId) {
  return request(
    'POST',
    `/api/model-providers/${encodeURIComponent(providerId)}/default`,
  )
}

export function toggleFallbackModelProvider(providerId) {
  return request(
    'POST',
    `/api/model-providers/${encodeURIComponent(providerId)}/fallback`,
  )
}

export function testModelProvider(body) {
  return request('POST', '/api/model-providers/test', body)
}

export function getDataCredential() {
  return request('GET', '/api/data-credential')
}

export function saveDataCredential(body) {
  return request('PUT', '/api/data-credential', body)
}

// ---------- Token 用量统计 ----------

export function getTokenUsageOverview(params) {
  return request('GET', `/api/token-usage/overview${qs(params)}`)
}

export function getTokenUsageRecords(params) {
  return request('GET', `/api/token-usage/records${qs(params)}`)
}

export function getTokenUsagePrices() {
  return request('GET', '/api/token-usage/prices')
}

export function saveTokenUsagePrices(items) {
  return request('PUT', '/api/token-usage/prices', { items })
}

// ---------- 流程模板 ----------

export function listFlowTemplates() {
  return request('GET', '/api/bid-eval-flows/templates')
}

export function getFlowTemplate(templateId) {
  return request(
    'GET',
    `/api/bid-eval-flows/templates/${encodeURIComponent(templateId)}`,
  )
}

export function saveFlowTemplate(body) {
  return request('POST', '/api/bid-eval-flows/templates', body)
}

export function queryAudit(params) {
  return request('GET', `/api/audit${qs(params)}`)
}

export function exportAuditCsv(params) {
  return download(`/api/audit/export${qs(params)}`, 'X-Audit-Export-Rows')
}

// ---------- 公开公示网站 ----------

export function listNoticeSites(params) {
  return request('GET', `/api/notice-sites${qs(params)}`)
}

export function getNoticeSiteOverview() {
  return request('GET', '/api/notice-sites/overview')
}

export function updateNoticeSite(id, body) {
  return request('PUT', `/api/notice-sites/${encodeURIComponent(id)}`, body)
}

export function crawlNoticeSite(id, body = {}) {
  return request('POST', `/api/notice-sites/${encodeURIComponent(id)}/crawl`, body)
}

export function crawlNoticeSites(body = {}) {
  return request('POST', '/api/notice-sites/crawl', body)
}

export function listNoticeSiteRuns(params) {
  return request('GET', `/api/notice-sites/runs${qs(params)}`)
}

export function listNoticeSiteArticles(params) {
  return request('GET', `/api/notice-sites/articles${qs(params)}`)
}

export function getNoticeSiteArticle(id) {
  return request('GET', `/api/notice-sites/articles/${encodeURIComponent(id)}`)
}

export function updateNoticeArticleAiCategory(id, aiCategories) {
  return request('PUT', `/api/notice-sites/articles/${encodeURIComponent(id)}/ai-category`, { aiCategories })
}

export function getNoticeArticleClassifyStatus() {
  return request('GET', '/api/notice-sites/articles/classify/status')
}

export function classifyNoticeArticles(body = {}) {
  return request('POST', '/api/notice-sites/articles/classify', body)
}

export function getNoticeArticlePushStatus() {
  return request('GET', '/api/notice-sites/articles/push/status')
}

export function pushNoticeArticles(body = {}) {
  return request('POST', '/api/notice-sites/articles/push', body)
}

export function getNoticePushConfig() {
  return request('GET', '/api/notice-sites/push/config')
}

export function updateNoticePushConfig(body = {}) {
  return request('PUT', '/api/notice-sites/push/config', body)
}

export function createNoticePushTarget(body = {}) {
  return request('POST', '/api/notice-sites/push/targets', body)
}

export function updateNoticePushTarget(id, body = {}) {
  return request('PUT', `/api/notice-sites/push/targets/${encodeURIComponent(id)}`, body)
}

export function deleteNoticePushTarget(id) {
  return request('DELETE', `/api/notice-sites/push/targets/${encodeURIComponent(id)}`)
}

export function getNoticeSiteSchedule() {
  return request('GET', '/api/notice-sites/schedule')
}

export function updateNoticeSiteSchedule(body) {
  return request('PUT', '/api/notice-sites/schedule', body)
}

// ---------- 文件下载 ----------

export async function download(url, rowsHeader = 'X-Coverage-Rows') {
  const endFeedback = beginFeedback('GET', url)
  try { return await downloadInner(url, rowsHeader) } finally { endFeedback() }
}
async function downloadInner(url, rowsHeader) {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) throw await parseError(res)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = /filename="?([^";]+)"?/.exec(disposition)
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = match ? match[1] : 'download'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(href)
  return res.headers.get(rowsHeader)
}

export function exportProfileFile(profileId, { version, format } = {}) {
  return download(
    `/api/annotations/${encodeURIComponent(profileId)}/export${qs({ version, format })}`,
  )
}

export function exportCoverageCsv(taskId) {
  return download(`/api/tasks/${encodeURIComponent(taskId)}/result/coverage.csv`)
}

// ---------- 品牌配置 ----------

export function getBranding() {
  return request('GET', '/api/branding')
}

export function getAdminBranding() {
  return request('GET', '/api/admin/branding')
}

export function saveBranding(body) {
  return request('PUT', '/api/admin/branding', body)
}
