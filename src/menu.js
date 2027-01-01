/**
 * 菜单显隐配置（看板#64）：管理员在「菜单管理」开关，持久化后端
 * sys_menu_visibility；前端角色过滤后再叠加本配置，隐藏即不渲染。
 * 接口不可达时用默认（公开公示默认隐藏，其余显示），不阻断导航。
 */
import { reactive } from 'vue'
import { request } from './api'

export const menuState = reactive({ loaded: false, items: [], byKey: {} })

const DEFAULT_HIDDEN = new Set(['notice-sites'])

export async function loadMenuVisibility(force = false) {
  if (menuState.loaded && !force) return menuState.items
  try {
    const items = await request('GET', '/api/menu-visibility')
    menuState.items = Array.isArray(items) ? items : []
  } catch {
    menuState.items = []
  }
  menuState.byKey = Object.fromEntries(menuState.items.map((i) => [i.key, i]))
  menuState.loaded = true
  return menuState.items
}

/** 菜单是否显示：后端配置优先，未配置走默认；菜单管理永不隐藏。 */
export function menuVisible(key) {
  if (key === 'menu-admin') return true
  const item = menuState.byKey[key]
  if (item) return item.visible !== false
  return !DEFAULT_HIDDEN.has(key)
}

export async function setMenuVisible(key, visible) {
  const r = await request('PUT', `/api/menu-visibility/${encodeURIComponent(key)}`, { visible })
  await loadMenuVisibility(true)
  return r
}
