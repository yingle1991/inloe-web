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
