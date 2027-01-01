import { reactive } from 'vue'

// 全局请求反馈：任何接口在飞时顶部进度条+右下角状态牌，Boss 不用猜在运行还是报错。
export const feedback = reactive({ pending: 0, visible: false, label: '处理中…', startedAt: 0, elapsed: 0 })
let showTimer = null
let tickTimer = null

export function labelFor(method, url) {
  const u = String(url || '')
  if (u.includes('/pm/kb/ingests') && method !== 'GET') return u.includes('/publish') ? '发布入库中…' : '上传抽取中（扫描件含 OCR 识别，请稍候）…'
  if (u.includes('/match')) return '清单匹配知识库中…'
  if (u.includes('/pm/kb/projects')) return '上传清单中…'
  if (u.includes('/confirm')) return '确认候选中…'
  if (u.includes('/documents')) return '上传文件中…'
  if (u.includes('/runs') || u.includes('/recheck')) return '审查运行中（规则判定+AI 复核）…'
  if (u.includes('/auth/login')) return '登录中…'
  if (u.includes('export') || u.includes('/download')) return '导出生成中…'
  return method === 'GET' ? '加载中…' : '提交处理中…'
}

const SILENT = ['/api/auth/csrf', '/api/auth/me']
export function beginFeedback(method, url) {
  if (SILENT.some((s) => String(url).startsWith(s))) return () => {}
  feedback.pending += 1
  feedback.label = labelFor(method, url)
  if (feedback.pending === 1) {
    feedback.startedAt = Date.now()
    feedback.elapsed = 0
    clearTimeout(showTimer)
    showTimer = setTimeout(() => { if (feedback.pending > 0) feedback.visible = true }, 250)
    clearInterval(tickTimer)
    tickTimer = setInterval(() => { feedback.elapsed = Math.floor((Date.now() - feedback.startedAt) / 1000) }, 500)
  }
  let done = false
  return () => {
    if (done) return
    done = true
    feedback.pending = Math.max(0, feedback.pending - 1)
    if (feedback.pending === 0) {
      feedback.visible = false
      clearTimeout(showTimer)
      clearInterval(tickTimer)
    }
  }
}
