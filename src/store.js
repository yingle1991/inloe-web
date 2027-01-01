import { reactive } from 'vue'
import { currentUser, getBranding, logout } from './api'

export const DEFAULT_BRANDING = Object.freeze({
  brandName: 'INLOE',
  logoText: 'IN',
  brandSubtitle: '招投标管理端',
  loginTitle: '登录管理端',
  loginSubtitle: 'AI 招投标数字员工平台 · 管理端',
  documentTitle: 'INLOE 招投标管理端',
  updatedBy: '',
  updatedAt: null,
})

export const state = reactive({
  user: null,
  branding: { ...DEFAULT_BRANDING },
})

export function applyBranding(branding) {
  state.branding = { ...DEFAULT_BRANDING, ...(branding || {}) }
  applyDocumentTitle()
  return state.branding
}

export function applyDocumentTitle() {
  const b = state.branding
  const title = (b.documentTitle || '').trim()
    || [b.brandName, b.brandSubtitle].filter(Boolean).join(' ').trim()
  if (title) document.title = title
}

export async function loadBranding() {
  try {
    return applyBranding(await getBranding())
  } catch {
    applyDocumentTitle()
    return state.branding
  }
}

export async function loadUser() {
  state.user = await currentUser()
  return state.user
}

export async function signOut() {
  await logout()
  state.user = null
}

export function roleLabel(role) {
  return { SUBMITTER: '提交人', APPROVER: '审批人', ANALYST: '分析员', ADMIN: '管理员' }[role] || role
}

export function homePathForRole(user) {
  if (!user) return '/entry'
  if (user.role === 'SUBMITTER' || user.role === 'APPROVER') return '/workbench'
  if (user.role === 'ADMIN') return '/checklists'
  return '/entry'
}
