/**
 * INLOE 业务 API 客户端：会话 Cookie + CSRF，经 Vite 代理同源访问。
 */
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

// ---------- 文件下载 ----------

export async function download(url) {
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
  return res.headers.get('X-Coverage-Rows')
}

export function exportProfileFile(profileId, { version, format } = {}) {
  return download(
    `/api/annotations/${encodeURIComponent(profileId)}/export${qs({ version, format })}`,
  )
}

export function exportCoverageCsv(taskId) {
  return download(`/api/tasks/${encodeURIComponent(taskId)}/result/coverage.csv`)
}
