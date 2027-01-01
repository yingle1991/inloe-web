/**
 * 招标侧事前审查 API 层（契约：opc-work/products/issuer-review-dev-plan.md §5.1，前缀 /api/issuer）。
 * 开关：默认真实接口；仅 VITE_ISSUER_MOCK=true 时用 mock（2026-12-31 修：部署构建漏注入曾致规则库只显 mock 2 条）。
 * mock 数据与 API DTO 同构（见 issuer-workbench-frontend-mock.md §2），切真实只换数据源。
 *
 * 契约核对（2026-12-29，P0 共 29 端点，本文件全覆盖）：
 * 审查任务 5 / 审查执行 5 / 命中确认 5 / 复审 diff 1 / 报告导出 4 / 规则库 8 / 待办 1。
 * P1 的 stats/rules、stats/reviews、backtests 不在 P0 29 内，未接。
 *
 * 字段口径（2026-12-29 后端部署后登录态实探，按后端实际适配，页面期望形状不变）：
 * - 后端裸 DTO、错误 {code,message}；分页 {items,page,size,total}（非 list/pageSize）。
 * - 审查：title/purchaseMethod(中文)/category(中文)/status 小写(confirming/void…)/
 *   currentVersionNo/overallConclusion 中文；列表无四级计数与未闭环，适配层逐条补 summary。
 * - 命中：riskLevel fatal|serious|general|advice、disposition blocker|must_fix|
 *   fix_advice|optimize、confirmAction accept|reject|keep、rectifyStatus
 *   pending|partial|done|kept、thresholdKind legal|experience；无 version 乐观锁。
 * - findings 返回全部轮次（实测 24+20=44），适配层只保留最新轮次与 summary 口径对齐。
 * - 写：createReview {title,purchaseMethod,category,budgetAmount}；上传字段名 file（已实探）；
 *   batch-confirm {findingIds,action,reason}（单动作）；exports format html|csv|pdf；
 *   updateFact {valueText,reason}；diff 须 ?fromRun=&toRun=（无参 400）。
 * - todos/rule-releases/rule-results/facts/events 为裸数组，适配层合成页面形状。
 */
import { download, request, requestForm } from '../api'
import reviewDetail from '../mocks/issuer/review-detail.json'
import findings from '../mocks/issuer/findings.json'
import facts from '../mocks/issuer/facts.json'
import ruleResults from '../mocks/issuer/rule-results.json'
import events from '../mocks/issuer/events.json'
import todos from '../mocks/issuer/todos.json'
import reviews from '../mocks/issuer/reviews.json'
import diff from '../mocks/issuer/diff.json'
import rules from '../mocks/issuer/rules.json'
import ruleDetail from '../mocks/issuer/rule-detail.json'
import summary from '../mocks/issuer/summary.json'

export const ISSUER_MOCK = import.meta.env.VITE_ISSUER_MOCK === 'true'

const clone = (v) => JSON.parse(JSON.stringify(v))
const delay = (v) => new Promise((r) => setTimeout(() => r(clone(v)), 120))
const enc = encodeURIComponent

/** 兼容裸 DTO 与 {code,message,data} 信封两种响应。 */
function unwrap(body) {
  if (body && typeof body === 'object' && 'data' in body && ('code' in body || 'message' in body)) {
    return body.data
  }
  return body
}

async function call(method, url, payload) {
  return unwrap(await request(method, url, payload))
}

function qs(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.append(k, v)
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

// mock 写操作落在内存副本上，刷新页面重置
const state = {
  findings: clone(findings),
  reviews: clone(reviews),
  rules: clone(rules),
  projects: [],
  projectDocuments: [],
}

export const PROCUREMENT_METHODS = {
  OPEN_TENDER: '公开招标',
  INVITED_TENDER: '邀请招标',
  BIDDING: '竞价',
  INQUIRY: '询比价',
  COMPETITIVE_NEGOTIATION: '竞争性谈判',
  SINGLE_SOURCE: '单一来源',
}
export const CATEGORIES = { ENGINEERING: '工程', GOODS: '货物', SERVICES: '服务' }

// ---------- 后端实际字段 -> 页面期望形状（仅真实模式） ----------
const RISK_UP = { fatal: 'FATAL', serious: 'SERIOUS', general: 'GENERAL', advice: 'ADVISORY', advisory: 'ADVISORY' }
const DISP_UP = { blocker: 'BLOCKER', must_fix: 'MUST_FIX', fix_advice: 'SHOULD_FIX', optimize: 'OPTIMIZE' }
const CONFIRM_UP = { accept: 'ACCEPT', reject: 'REJECT', keep: 'KEEP_WITH_REASON' }
const CONFIRM_DOWN = { ACCEPT: 'accept', REJECT: 'reject', KEEP_WITH_REASON: 'keep' }
const RECTIFY_UP = { pending: 'NOT_STARTED', partial: 'PARTIAL', done: 'DONE', kept: 'NOT_APPLICABLE' }
const RECTIFY_DOWN = { NOT_STARTED: 'pending', IN_PROGRESS: 'pending', PARTIAL: 'partial', DONE: 'done', NOT_APPLICABLE: 'kept' }
const STATUS_LABEL = {
  draft: '草稿', pending: '待审查', running: '审查中', confirming: '待确认', rectifying: '整改中',
  rechecking: '待复审', completed: '已完成', void: '已作废', voided: '已作废',
}
const TODO_LABEL = { confirm: '待确认', rectify: '待整改', recheck: '待复审' }

function pageOf(body, mapItem) {
  const items = Array.isArray(body) ? body : body?.items || body?.list || []
  return {
    list: items.map(mapItem),
    page: body?.page ?? 1,
    pageSize: body?.size ?? body?.pageSize ?? items.length,
    total: body?.total ?? items.length,
  }
}
function budgetLabel(amount) {
  if (amount === null || amount === undefined) return '—'
  return amount >= 10000 ? `${amount / 10000} 万元` : `${amount} 元`
}
function riskCounts(byRiskLevel = {}) {
  const out = { FATAL: 0, SERIOUS: 0, GENERAL: 0, ADVISORY: 0 }
  Object.entries(byRiskLevel).forEach(([k, v]) => { out[RISK_UP[k] || k] = v })
  return out
}
function normReview(r = {}) {
  return {
    ...r,
    projectName: r.title ?? r.projectName ?? '',
    procurementMethodLabel: r.purchaseMethod ?? r.procurementMethodLabel ?? '—',
    categoryLabel: r.category ?? r.categoryLabel ?? '—',
    budgetLabel: budgetLabel(r.budgetAmount),
    documentVersionNo: r.currentVersionNo ?? r.documentVersionNo ?? 0,
    roundNo: r.currentVersionNo ?? r.roundNo ?? 0,
    statusLabel: STATUS_LABEL[r.status] || r.status || '—',
    overallConclusionLabel: r.overallConclusion || '—',
    byRiskLevel: riskCounts(r.byRiskLevel),
    unclosedCount: r.unclosedCount ?? 0,
    handlerName: r.ownerUserId || r.handlerName || '—',
    allowedActions: r.status === 'void' ? ['VIEW_REPORT'] : ['VIEW_REPORT', 'RECTIFY', 'VOID'],
  }
}
function normFinding(f = {}) {
  return {
    ...f,
    riskLevel: RISK_UP[f.riskLevel] || f.riskLevel,
    disposition: DISP_UP[f.disposition] || f.disposition,
    confirmAction: f.confirmAction ? CONFIRM_UP[f.confirmAction] || f.confirmAction : null,
    rectifyStatus: RECTIFY_UP[f.rectifyStatus] || f.rectifyStatus || 'NOT_STARTED',
    thresholdKind: f.thresholdKind === 'legal' ? 'REGULATION' : f.thresholdKind === 'experience' ? 'EXPERIENCE' : f.thresholdKind,
    locator: f.locator || '—',
    basis: Array.isArray(f.basis) ? f.basis : f.basis ? [{ name: f.basis, clause: '' }] : [],
    hitExplanation: f.hitExplanation || f.suggestion || '',
    suspectLabel: f.certainty === 'suspect' ? '疑似' : undefined,
    version: f.version ?? 1,
  }
}
/** findings 全轮次 -> 最新轮次（按命中创建时间最晚的 runId） */
function latestFindings(items) {
  if (!items.length) return items
  const latest = [...items].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).at(-1)
  return items.filter((f) => f.runId === latest.runId)
}
async function fetchFindings(reviewId) {
  const body = await call('GET', `/api/issuer/reviews/${enc(reviewId)}/findings?size=200`)
  const items = Array.isArray(body) ? body : body?.items || body?.list || []
  return { body, items, latest: latestFindings(items) }
}
function normRule(r = {}) {
  const basis = [...(r.legalBasis || []), ...(r.enterpriseBasis || [])]
  return {
    ...r,
    ruleName: r.name ?? r.ruleName ?? '',
    partLabel: r.part ?? r.partLabel ?? '—',
    dimensionLabel: r.dimension ?? r.dimensionLabel ?? '—',
    riskLevel: RISK_UP[r.riskLevel] || r.riskLevel,
    applicableMethods: r.applicableMethods?.length ? r.applicableMethods : ['全部'],
    basisSummary: basis.length ? basis.map((b) => (typeof b === 'string' ? b : b.name || '')).join('；') : '—',
  }
}

// ---------- 待办（1） ----------
export async function getTodos() {
  if (ISSUER_MOCK) return delay(todos)
  const body = await call('GET', '/api/issuer/todos')
  const items = Array.isArray(body) ? body : body?.items || body?.list || []
  const sum = (type) => items.filter((t) => t.todoType === type).reduce((n, t) => n + (t.pendingCount || 0), 0)
  return {
    summary: {
      pendingConfirm: sum('confirm'),
      rectifying: sum('rectify'),
      pendingRecheck: sum('recheck'),
      overdue: items.filter((t) => t.overdue).length,
    },
    list: items.map((t) => ({
      ...t,
      type: t.todoType,
      typeLabel: TODO_LABEL[t.todoType] || t.todoType || '待办',
      projectName: t.title ?? '',
      findingCount: t.pendingCount ?? 0,
      stayDays: t.since ? Math.max(0, Math.floor((Date.now() - new Date(t.since)) / 86400000)) : 0,
      overdueDays: t.overdueDays ?? 0,
    })),
  }
}

// ---------- 招采项目与项目文件（复用招标工作台同一上传解析通道） ----------
export async function listProjects(params = {}) {
  if (ISSUER_MOCK) return delay({ list: state.projects, total: state.projects.length })
  const body = await call('GET', `/api/projects${qs({ limit: 200, ...params })}`)
  const items = Array.isArray(body) ? body : body?.items || []
  return { list: items, total: body?.total ?? items.length }
}

export async function createProject(payload) {
  if (ISSUER_MOCK) {
    const item = {
      projectId: 'prj_mock_' + Date.now(),
      name: payload.name,
      code: payload.code || null,
      buyer: payload.buyer || null,
      stage: payload.stage || 'tender',
      bidderRole: payload.bidderRole || 'TENDERER',
    }
    state.projects.unshift(item)
    return delay(item)
  }
  return call('POST', '/api/projects', { bidderRole: 'TENDERER', ...payload })
}

export async function listProjectDocuments(projectId, kind = 'tender') {
  if (ISSUER_MOCK) {
    const list = state.projectDocuments.filter((d) => d.projectId === projectId && d.kind === kind)
    return delay({ list, total: list.length })
  }
  const body = await call('GET', `/api/projects/${enc(projectId)}/documents${qs({ kind })}`)
  const items = Array.isArray(body) ? body : body?.items || []
  return { list: items, total: body?.total ?? items.length }
}

export async function uploadProjectDocument(projectId, file, { kind = 'tender', subject = '', version = '' } = {}) {
  if (ISSUER_MOCK) {
    const item = {
      documentId: 'doc_mock_' + Date.now(),
      projectId,
      filename: file?.name || '未命名文件',
      kind,
      subject: subject || null,
      version: version || null,
      status: 'READY',
      parseStatus: 'PARSED',
      blockCount: 1,
    }
    state.projectDocuments.unshift(item)
    return delay(item)
  }
  const form = new FormData()
  form.append('file', file)
  return unwrap(await requestForm(
    `/api/projects/${enc(projectId)}/documents${qs({ kind, subject, version })}`,
    form,
  ))
}

// ---------- 审查任务（5） ----------
export async function listReviews(params = {}) {
  if (ISSUER_MOCK) {
    let list = state.reviews.list
    if (params.keyword) list = list.filter((r) => r.projectName.includes(params.keyword))
    if (params.projectId) list = list.filter((r) => r.projectId === params.projectId)
    if (params.statusLabel) list = list.filter((r) => r.statusLabel === params.statusLabel)
    if (params.status) list = list.filter((r) => r.status === params.status)
    return delay({ list, page: 1, pageSize: 20, total: list.length })
  }
  const { statusLabel, ...rest } = params
  const body = await call('GET', `/api/issuer/reviews${qs({ size: 50, ...rest })}`)
  const page = pageOf(body, normReview)
  // 列表无四级计数/未闭环，逐条补 summary（试点量级可接受）
  await Promise.all(page.list.map(async (r) => {
    try {
      const sum = await call('GET', `/api/issuer/reviews/${enc(r.reviewId)}/summary`)
      r.byRiskLevel = riskCounts(sum.byRiskLevel)
      r.unclosedCount = sum.unclosedCount ?? 0
    } catch { /* 单条失败不挡列表 */ }
  }))
  return page
}

export async function getReview(id) {
  if (ISSUER_MOCK) return delay(reviewDetail)
  const [raw, sum, found] = await Promise.all([
    call('GET', `/api/issuer/reviews/${enc(id)}`),
    call('GET', `/api/issuer/reviews/${enc(id)}/summary`).catch(() => ({})),
    fetchFindings(id).catch(() => ({ latest: [] })),
  ])
  const review = normReview(raw)
  const latestRunId = found.latest[0]?.runId
  const run = latestRunId ? await call('GET', `/api/issuer/runs/${enc(latestRunId)}`).catch(() => null) : null
  const cov = run?.coverage || sum.coverage
  const byDisposition = {}
  Object.entries(sum.byDisposition || {}).forEach(([k, v]) => { byDisposition[DISP_UP[k] || k] = v })
  return {
    ...review,
    summary: {
      unclosedCount: sum.unclosedCount ?? 0,
      pendingConfirmCount: found.latest.filter((f) => !f.confirmAction).length,
      byDisposition,
    },
    currentDocument: {
      documentId: raw.currentDocumentId || sum.documentId || '',
      fileName: raw.currentDocumentId || sum.documentId || '—',
      versionNo: raw.currentVersionNo ?? 0,
      contentHash: sum.contentHash || run?.contentHash || '—',
    },
    currentRun: {
      runId: latestRunId || '',
      roundNo: run?.roundNo ?? raw.currentVersionNo ?? 0,
      ruleReleaseLabel: raw.lockedReleaseId || sum.ruleReleaseId || '—',
      coverage: {
        declaration: cov
          ? `覆盖声明：规则共 ${cov.totalRules} 条，启用 ${cov.enabledRules} 条，停用 ${cov.disabledRules} 条；结果分布 ${JSON.stringify(cov.byOutcome || {})}。C 类未判定-需外部数据预警 ${(cov.externalDataWarnings || []).length} 条，不算通过/命中，不升级结论。`
          : '覆盖声明：暂无审查轮次。',
        externalDataWarnings: cov?.externalDataWarnings || [],
      },
    },
    confirmPolicy: { currentUserCanConfirm: true },
  }
}

/** payload: {projectId, projectName, procurementMethod, category, budgetAmount, ...} */
export async function createReview(payload) {
  if (ISSUER_MOCK) {
    const item = {
      reviewId: 'rev_mock_' + Date.now(),
      projectId: payload.projectId,
      projectName: payload.projectName,
      procurementMethod: payload.procurementMethod,
      procurementMethodLabel:
        payload.procurementMethodLabel || PROCUREMENT_METHODS[payload.procurementMethod] || '',
      category: payload.category,
      categoryLabel: payload.categoryLabel || CATEGORIES[payload.category] || '',
      budgetAmount: payload.budgetAmount ?? null,
      budgetLabel:
        payload.budgetLabel ||
        (payload.budgetAmount ? `${payload.budgetAmount / 10000} 万元` : '—'),
      documentVersionNo: 0,
      roundNo: 0,
      status: 'DRAFT',
      statusLabel: '草稿',
      overallConclusion: null,
      overallConclusionLabel: '—',
      byRiskLevel: { FATAL: 0, SERIOUS: 0, GENERAL: 0, ADVISORY: 0 },
      unclosedCount: 0,
      handlerName: '当前用户',
      updatedAt: new Date().toISOString(),
      allowedActions: ['VIEW_REPORT'],
    }
    state.reviews.list.unshift(item)
    return delay(item)
  }
  // 后端实际：title/purchaseMethod(中文)/category(中文)/budgetAmount(元)/projectId；日期字段后端未接，不传
  const body = {
    projectId: payload.projectId,
    title: payload.projectName,
    purchaseMethod: PROCUREMENT_METHODS[payload.procurementMethod] || payload.procurementMethod,
    category: CATEGORIES[payload.category] || payload.category,
    budgetAmount: payload.budgetAmount ?? null,
  }
  return normReview(await call('POST', '/api/issuer/reviews', body))
}

/** 上传采购文件新版本（multipart，字段名 file）。mock 只登记文件名。 */
export async function uploadDocument(reviewId, file) {
  if (ISSUER_MOCK) {
    return delay({
      documentId: 'doc_mock_' + Date.now(),
      fileName: file?.name || '',
      versionNo: 1,
      parseStatus: 'PARSED',
    })
  }
  const form = new FormData()
  form.append('file', file) // 字段名 file 已实探确认（错字段名 400、file 进业务校验）
  const doc = unwrap(await requestForm(`/api/issuer/reviews/${enc(reviewId)}/documents`, form))
  return { ...doc, documentId: doc?.documentId || doc?.id || doc?.currentDocumentId || '' }
}

/** 绑定项目已解析文件版本（复用 bid_block，不重复上传解析）。 */
export async function bindReviewDocument(reviewId, documentId) {
  if (ISSUER_MOCK) {
    return delay({ reviewId, currentDocumentId: documentId, currentVersionNo: 1, status: 'pending' })
  }
  return normReview(await call('POST', `/api/issuer/reviews/${enc(reviewId)}/documents/${enc(documentId)}`))
}

export async function voidReview(id, reason) {
  if (ISSUER_MOCK) {
    const r = state.reviews.list.find((x) => x.reviewId === id)
    if (r) {
      r.status = 'VOIDED'
      r.statusLabel = '已作废'
    }
    return delay({ ok: true, reason })
  }
  return call('POST', `/api/issuer/reviews/${enc(id)}/void`, { reason })
}

// ---------- 审查执行（5） ----------
/** 发起审查/复审。payload 可带 {documentId, ruleReleaseId}，空则服务端取当前文件与锁定版本。 */
export async function createRun(reviewId, payload = {}) {
  if (ISSUER_MOCK) {
    return delay({ runId: 'run_001_r1', reviewId, roundNo: 1, status: 'COMPLETED' })
  }
  return call('POST', `/api/issuer/reviews/${enc(reviewId)}/runs`, payload)
}

export async function getRun(runId) {
  if (ISSUER_MOCK) {
    return delay({ runId, roundNo: 1, status: 'COMPLETED', coverage: reviewDetail.currentRun.coverage })
  }
  return call('GET', `/api/issuer/runs/${enc(runId)}`)
}

export async function getRuleResults(runId) {
  if (ISSUER_MOCK) return delay(ruleResults)
  const body = await call('GET', `/api/issuer/runs/${enc(runId)}/rule-results`)
  const items = Array.isArray(body) ? body : body?.items || body?.list || []
  return { list: items.map((r) => ({ ...r, ruleName: r.ruleName || r.checkpointId || '—', result: r.outcome || r.result })), total: items.length }
}

export async function getFacts(runId) {
  if (ISSUER_MOCK) return delay(facts)
  const body = await call('GET', `/api/issuer/runs/${enc(runId)}/facts`)
  const items = Array.isArray(body) ? body : body?.items || body?.facts || []
  return {
    facts: items.map((f) => ({
      ...f,
      field: f.fieldName,
      label: f.fieldName,
      value: f.valueText,
      confidence: f.confidence >= 0.9 ? 'high' : f.confidence >= 0.7 ? 'medium' : 'low',
      evidenceLocator: f.evidenceQuote || f.locator || '—',
      corrected: !!f.correctedBy,
      correction: f.originalValue ? { originalValue: f.originalValue } : null,
    })),
  }
}

/** 修正关键字段（留痕）：{value, reason}，修正后需重跑判定。 */
export async function updateFact(runId, field, value, reason) {
  if (ISSUER_MOCK) {
    const f = facts.facts.find((x) => x.field === field)
    return delay({ ...(f || { field }), value, corrected: true })
  }
  return call('PUT', `/api/issuer/runs/${enc(runId)}/facts/${enc(field)}`, { valueText: String(value), reason })
}

// ---------- 命中确认（5） ----------
export async function getFindings(reviewId, params = {}) {
  if (ISSUER_MOCK) return delay(state.findings)
  const { latest } = await fetchFindings(reviewId)
  return { list: latest.map(normFinding), page: 1, pageSize: latest.length, total: latest.length }
}

/** action: ACCEPT/REJECT/KEEP_WITH_REASON；version 为乐观锁（finding.version）。 */
export async function confirmFinding(findingId, action, reason, version) {
  if (ISSUER_MOCK) {
    const f = state.findings.list.find((x) => x.findingId === findingId)
    if (f) {
      f.confirmAction = action
      f.confirmReason = reason || null
      f.confirmBy = '当前用户（mock）'
      f.confirmAt = new Date().toISOString()
      f.version += 1
      if (action !== 'ACCEPT') f.rectifyStatus = 'NOT_APPLICABLE'
    }
    return delay(f)
  }
  return normFinding(await call('POST', `/api/issuer/findings/${enc(findingId)}/confirm`, { action: CONFIRM_DOWN[action] || action, reason }))
}

/** 批量确认（同规则同判定点护栏在服务端）：items=[{findingId, action, reason, version}] */
export async function batchConfirmFindings(items) {
  if (ISSUER_MOCK) {
    for (const it of items) await confirmFinding(it.findingId, it.action, it.reason, it.version)
    return delay({ ok: true, count: items.length })
  }
  // 后端实际：{findingIds, action, reason} 单动作批量（items 形状 400 已实探）
  return call('POST', '/api/issuer/findings/batch-confirm', {
    findingIds: items.map((i) => i.findingId),
    action: CONFIRM_DOWN[items[0]?.action] || items[0]?.action,
    reason: items[0]?.reason,
  })
}

export async function rectifyFinding(findingId, rectifyStatus, note, version) {
  if (ISSUER_MOCK) {
    const f = state.findings.list.find((x) => x.findingId === findingId)
    if (f) {
      f.rectifyStatus = rectifyStatus
      f.rectifyBy = '当前用户（mock）'
      f.rectifyAt = new Date().toISOString()
      f.version += 1
    }
    return delay(f)
  }
  return normFinding(await call('POST', `/api/issuer/findings/${enc(findingId)}/rectify`, {
    rectifyStatus: RECTIFY_DOWN[rectifyStatus] || rectifyStatus,
    note,
  }))
}

export async function getFindingEvents(findingId) {
  if (ISSUER_MOCK) return delay(events)
  const body = await call('GET', `/api/issuer/findings/${enc(findingId)}/events`)
  const items = Array.isArray(body) ? body : body?.events || body?.items || []
  return {
    events: items.map((e) => ({
      ...e,
      at: e.createdAt,
      actionLabel: e.action,
      operator: e.operatorId || e.operator || '—',
    })),
  }
}

// ---------- 复审 diff（1） ----------
export async function getDiff(reviewId, params = {}) {
  if (ISSUER_MOCK) return delay(diff)
  // 后端实际：?fromRun=&toRun= 必填（无参 400）；由 findings 推首末轮次
  let { fromRun, toRun } = params
  if (!fromRun || !toRun) {
    const { items } = await fetchFindings(reviewId)
    const runIds = [...new Set(items.map((f) => f.runId))]
    if (runIds.length < 2) {
      return { groups: { added: [], persisting: [], suspectedFixed: [], pendingManualLink: [] }, ruleReleaseLabel: '仅一轮，暂无 diff' }
    }
    fromRun = runIds[0]
    toRun = runIds.at(-1)
  }
  const body = await call('GET', `/api/issuer/reviews/${enc(reviewId)}/diff?fromRun=${enc(fromRun)}&toRun=${enc(toRun)}`)
  const map = (list) => (list || []).map((f) => ({ ...normFinding(f), matchLabel: f.matchLabel || f.recheckResult || '' }))
  return {
    ...body,
    ruleReleaseLabel: body.ruleReleaseLabel || '',
    groups: {
      added: map(body.added),
      persisting: map(body.persisting),
      suspectedFixed: map(body.suspectedFixed),
      pendingManualLink: map(body.needsManualLink || body.pendingManualLink),
    },
  }
}

// ---------- 报告导出（4） ----------
/** HTML 报告页地址（新窗口打开，服务端渲染+打印样式）。 */
export function reportHtmlUrl(reviewId) {
  return `/api/issuer/reviews/${enc(reviewId)}/report`
}

/** 服务端 CSV 导出（真实模式走下载；mock 返回 null 由页面本地生成）。 */
export async function downloadReportCsv(reviewId) {
  if (ISSUER_MOCK) return null
  return download(`/api/issuer/reviews/${enc(reviewId)}/report.csv`)
}

export async function registerExport(reviewId, format, purpose) {
  if (ISSUER_MOCK) return delay({ ok: true, format, purpose })
  return call('POST', `/api/issuer/reviews/${enc(reviewId)}/exports`, { format: String(format).toLowerCase(), purpose })
}

export async function getSummary(reviewId) {
  if (ISSUER_MOCK) return delay(summary)
  const sum = await call('GET', `/api/issuer/reviews/${enc(reviewId)}/summary`)
  return {
    ...sum,
    projectName: sum.title ?? '',
    documentHash: sum.contentHash || '—',
    ruleReleaseLabel: sum.ruleReleaseId || '—',
    overallConclusionLabel: sum.overallConclusion || '—',
    byRiskLevel: riskCounts(sum.byRiskLevel),
    exports: sum.exports || [],
  }
}

// ---------- 规则库（8） ----------
export async function listRules(params = {}) {
  if (ISSUER_MOCK) {
    let list = state.rules.list
    if (params.keyword)
      list = list.filter((r) => r.ruleId.includes(params.keyword) || r.ruleName.includes(params.keyword))
    if (params.judgeType) list = list.filter((r) => r.judgeType === params.judgeType)
    const page = params.page || 1
    const pageSize = params.size || 20
    return delay({
      list: list.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: list.length,
    })
  }
  // 后端单页上限 100，靠 page/size 翻页看全（规则共 125 条）
  const body = await call('GET', `/api/issuer/rules${qs({ page: 1, size: 20, ...params })}`)
  return pageOf(body, normRule)
}

export async function getRule(id) {
  if (ISSUER_MOCK) return delay(ruleDetail)
  const raw = await call('GET', `/api/issuer/rules/${enc(id)}`)
  const rule = normRule(raw)
  const basis = [...(raw.legalBasis || []), ...(raw.enterpriseBasis || [])]
  return {
    ...rule,
    checkpoints: (raw.checkpoints || []).map((c) => ({
      ...c,
      executorLabel: c.executorType || '—',
      thresholdLabel: c.params?.threshold || c.params?.desc || '—',
      editConstraint: c.params?.note || '',
    })),
    basis: basis.map((b) => (typeof b === 'string' ? { name: b, clause: '' } : b)),
    violationExample: raw.violationExample || '—',
    suggestionTemplate: raw.suggestionTemplate || '—',
    samples: raw.samples || { positiveCount: '—', negativeCount: '—', lastRegression: '—' },
  }
}

export async function updateRule(id, payload) {
  if (ISSUER_MOCK) return delay({ ok: true, ruleId: id, ...payload })
  return call('PUT', `/api/issuer/rules/${enc(id)}`, payload)
}

export async function toggleRule(id, enabled, reason) {
  if (ISSUER_MOCK) {
    const r = state.rules.list.find((x) => x.ruleId === id)
    if (r) r.enabled = enabled
    return delay({ ok: true, reason })
  }
  return call('POST', `/api/issuer/rules/${enc(id)}/toggle`, { enabled, reason })
}

/** 阈值配置：payload 带新阈值参数；法规红线类须填 basis/reason（服务端校验）。 */
export async function updateCheckpointThreshold(checkpointId, payload) {
  if (ISSUER_MOCK) return delay({ ok: true, checkpointId, ...payload })
  return call('PUT', `/api/issuer/checkpoints/${enc(checkpointId)}/threshold`, payload)
}

export async function listRuleReleases(params = {}) {
  if (ISSUER_MOCK) {
    return delay({
      list: [
        {
          ruleReleaseId: 'rel_v1_0',
          label: 'v1.0-试点版（构造）',
          status: 'ACTIVE',
          publishedAt: '2026-12-29T09:00:00+08:00',
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    })
  }
  const body = await call('GET', `/api/issuer/rule-releases${qs(params)}`)
  const items = Array.isArray(body) ? body : body?.items || body?.list || []
  return {
    list: items.map((r) => ({
      ...r,
      ruleReleaseId: r.releaseId,
      label: r.versionNo,
      status: r.effectiveTo ? 'SUPERSEDED' : 'ACTIVE',
    })),
    page: 1,
    pageSize: items.length,
    total: items.length,
  }
}

/** 发布规则版本：后端必填 versionNo（空体 400 已实探）。 */
export async function createRuleRelease(payload = {}) {
  if (ISSUER_MOCK) return delay({ ok: true, ruleReleaseId: 'rel_mock_' + Date.now(), ...payload })
  return call('POST', '/api/issuer/rule-releases', payload)
}

export async function rollbackRuleRelease(releaseId, reason) {
  if (ISSUER_MOCK) return delay({ ok: true, ruleReleaseId: releaseId, reason })
  return call('POST', `/api/issuer/rule-releases/${enc(releaseId)}/rollback`, { reason })
}
