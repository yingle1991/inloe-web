import { reactive } from 'vue'
import { currentUser, logout } from './api'

export const state = reactive({ user: null })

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
