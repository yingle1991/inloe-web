export function formatTime(value) {
  if (value === null || value === undefined || value === '') return '—'
  const date = typeof value === 'number' || /^\d+$/.test(String(value))
    ? new Date(Number(value))
    : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

export function formatAmountRange(minAmount, maxAmount) {
  const hasMin = minAmount !== null && minAmount !== undefined && minAmount !== ''
  const hasMax = maxAmount !== null && maxAmount !== undefined && maxAmount !== ''
  if (!hasMin && !hasMax) return '不限'
  if (!hasMin) return `${formatWan(maxAmount)}以下`
  if (!hasMax) return `${formatWan(minAmount)}及以上`
  return `${formatWan(minAmount)}–${formatWan(maxAmount)}`
}

function formatWan(amount) {
  const wan = Number(amount) / 10000
  if (!Number.isFinite(wan)) return String(amount)
  return `${Number.isInteger(wan) ? wan : Number(wan.toFixed(4))}万`
}

export function scopeLabel(scope) {
  return { GROUP: '集团清单', ENTERPRISE: '企业清单' }[scope] || scope
}

export function scopeTagType(scope) {
  return scope === 'GROUP' ? 'warning' : 'primary'
}

export function versionStatusLabel(status) {
  return { DRAFT: '草稿', REVIEWING: '待审核', PUBLISHED: '已发布', REJECTED: '已驳回' }[status] || status
}

export function versionStatusType(status) {
  return (
    { REVIEWING: 'warning', PUBLISHED: 'success', REJECTED: 'danger' }[status] || 'info'
  )
}

const TASK_TYPE_LABELS = {
  BID_DOCUMENT_ANALYSIS: '招标文件分析',
  'bid-document-analysis': '招标文件分析',
  BID_DOMAIN_REVIEW: '招采域复核',
  'bid-domain-review': '招采域复核',
  BID_ASK: '招采问数',
  'bid-ask': '招采问数',
  'sol-ecommerce-after-sales-assistant': '电商售后客服助手',
  'sol-education-course-consultant-assistant': '教育培训课程顾问助手',
  'sol-finance-tax-compliance-assistant': '财税合规助手',
  'sol-hr-employee-service-assistant': 'HR 员工服务与人才数据助手',
  'sol-legal-contract-assistant': '企业法律合同审查助手',
  'sol-manufacturing-quality-assistant': '制造质量管理助手',
  'sol-medical-in-hospital-service-assistant': '医疗院内服务助手',
  'sol-park-government-service-assistant': '政企园区办事助手',
  'sol-property-service-assistant': '物业服务助手',
  'sol-sales-enablement-assistant': '销售作战助手',
  'sol-info-company-ops-manager-assistant': '数科/信息公司经理经营分析助手',
  'sol-gov-notice-assistant': '科技部通知公告助手',
}

export function taskTypeLabel(type) {
  if (TASK_TYPE_LABELS[type]) return TASK_TYPE_LABELS[type]
  if (typeof type === 'string' && type.startsWith('sol-')) return '行业方案数字员工'
  return type
}

export function isGeneralTask(task) {
  if (!task) return false
  const type = task.taskType || task.agentProfile || ''
  return task.projectId === 'general' || String(type).startsWith('sol-')
}

export function taskProjectLabel(task) {
  return isGeneralTask(task) ? '通用任务' : task?.projectId || '—'
}

export function taskStateLabel(state) {
  return (
    {
      CREATED: '已创建',
      AUTHORIZED: '已授权',
      QUEUED: '排队中',
      RUNNING: '执行中',
      WAITING_APPROVAL: '待审批',
      COMPLETED: '已完成',
      FAILED: '失败',
      CANCELLED: '已取消',
      TIMEOUT: '超时',
    }[state] || state
  )
}
