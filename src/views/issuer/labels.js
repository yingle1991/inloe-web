export const RISK = {
  FATAL: { label: '致命', type: 'danger' },
  SERIOUS: { label: '严重', type: 'warning' },
  GENERAL: { label: '一般', type: '' },
  ADVISORY: { label: '建议', type: 'info' },
}
export const DISPOSITION = {
  BLOCKER: { label: '阻断发布（提示）', type: 'danger', order: 0 },
  MUST_FIX: { label: '发布前必改', type: 'warning', order: 1 },
  SHOULD_FIX: { label: '提示整改', type: '', order: 2 },
  OPTIMIZE: { label: '建议优化', type: 'info', order: 3 },
}
export const CONFIRM = {
  ACCEPT: '已采纳',
  REJECT: '已驳回（误报）',
  KEEP_WITH_REASON: '说明保留',
}
export const RECTIFY = {
  NOT_STARTED: '未整改',
  IN_PROGRESS: '整改中',
  DONE: '已整改',
  PARTIAL: '部分整改',
  NOT_APPLICABLE: '不适用',
}
export const JUDGE = { A: 'A 硬规则', B: 'B 语义提示', C: 'C 数据预警' }
export const THRESHOLD = { REGULATION: '法规红线', EXPERIENCE: '经验预警' }
