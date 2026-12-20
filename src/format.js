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

export function taskTypeLabel(type) {
  return (
    {
      BID_DOCUMENT_ANALYSIS: '招标文件分析',
      'bid-document-analysis': '招标文件分析',
      BID_DOMAIN_REVIEW: '招采域复核',
      'bid-domain-review': '招采域复核',
      BID_ASK: '招采问数',
      'bid-ask': '招采问数',
    }[type] || type
  )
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
