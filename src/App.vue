<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { isAdmin, isAnalyst, isReviewer } from './api'
import { loadBranding, loadUser, roleLabel, signOut, state } from './store'
import { feedback } from './feedback'
import { loadMenuVisibility, menuVisible } from './menu'

const route = useRoute()
const router = useRouter()

const isLoginPage = computed(() => route.name === 'login')
const isBarePage = computed(() => isLoginPage.value || route.meta.layout === 'bare')
const activeMenu = computed(() => {
  const paths = ['/workbench/price-match','/workbench/price-list','/workbench/ingest-preview','/workbench/ontology',
    '/workbench/reviews/new','/workbench/reviews','/issuer/rules','/issuer/audit','/checklists',
    '/coverage','/knowledge','/videos','/agents','/app-workshop','/orgs','/users','/models','/usage','/branding',
    '/flow-templates','/notice-sites','/menu-admin','/audit','/workbench']
  return paths.find((x) => route.path === x || route.path.startsWith(x + '/')) || '/workbench'
})
const MENU_TITLES = {
  '/workbench': '工作台首页',
  '/workbench/reviews': '我的审查',
  '/workbench/reviews/new': '新建审查',
  '/workbench/price-match': '清单匹配',
  '/workbench/price-list': '价格清单',
  '/workbench/ingest-preview': '入库预览',
  '/workbench/ontology': '物料本体',
  '/checklists': '标注清单',
  '/coverage': '覆盖率看板',
  '/agents': '数字员工',
  '/app-workshop': '应用工坊',
  '/videos': '视频知识',
  '/knowledge': '文档知识库',
  '/orgs': '组织管理',
  '/users': '用户管理',
  '/models': '模型配置',
  '/usage': '用量统计',
  '/flow-templates': '流程模板',
  '/notice-sites': '公开公示网站',
  '/branding': '品牌设置',
  '/audit': '审计日志',
  '/issuer/rules': '审查规则库',
  '/issuer/audit': '审查轨迹',
  '/menu-admin': '菜单管理',
}
const activeTitle = computed(
  () => MENU_TITLES[activeMenu.value] || state.branding.brandName || 'INLOE',
)

const anyVisible = (keys) => keys.some((k) => menuVisible(k))
onMounted(() => {
  loadBranding()
  if (!isLoginPage.value) {
    loadMenuVisibility().catch(() => {})
    if (!state.user) loadUser().catch(() => {})
  }
})

const loggingOut = ref(false)
async function handleLogout() {
  if (loggingOut.value) return
  loggingOut.value = true
  try {
    await signOut()
  } finally {
    ElMessage.success('已退出登录')
    router.replace('/login')
    loggingOut.value = false
  }
}
</script>

<template>
  <div v-if="feedback.visible" class="global-progress" role="status" aria-live="polite">
    <div class="global-progress-bar" />
  </div>
  <div v-if="feedback.visible" class="global-status" role="status" aria-live="polite">
    <span class="global-spinner" />
    <span>{{ feedback.label }}</span>
    <span v-if="feedback.elapsed >= 3" class="global-elapsed">已用 {{ feedback.elapsed }} 秒</span>
  </div>
  <router-view v-if="isBarePage" />

  <el-container v-else class="layout">
    <el-aside class="sidebar" width="216px">
      <div class="brand">
        <div class="logo">{{ state.branding.logoText }}</div>
        <div class="brand-text">
          <b>{{ state.branding.brandName }}</b>
          <span v-if="state.branding.brandSubtitle">{{ state.branding.brandSubtitle }}</span>
        </div>
      </div>

      <el-menu :default-active="activeMenu" router class="nav">
        <div v-if="anyVisible(['workbench-home','my-reviews','new-review','issuer-rules','issuer-audit','checklists','coverage'])" class="nav-group">招标审查</div>
        <el-menu-item v-if="menuVisible('workbench-home')" index="/workbench">工作台首页</el-menu-item>
        <el-menu-item v-if="menuVisible('my-reviews')" index="/workbench/reviews">我的审查</el-menu-item>
        <el-menu-item v-if="menuVisible('new-review')" index="/workbench/reviews/new">新建审查</el-menu-item>
        <el-menu-item v-if="menuVisible('issuer-rules')" index="/issuer/rules">审查规则库</el-menu-item>
        <el-menu-item v-if="menuVisible('issuer-audit')" index="/issuer/audit">审查轨迹</el-menu-item>
        <el-menu-item v-if="isReviewer(state.user) && menuVisible('checklists')" index="/checklists">标注清单</el-menu-item>
        <el-menu-item v-if="menuVisible('coverage')" index="/coverage">覆盖率看板</el-menu-item>
        <div v-if="anyVisible(['price-match','price-list','ingest-preview','ontology'])" class="nav-group">投标报价</div>
        <el-menu-item v-if="menuVisible('price-match')" index="/workbench/price-match">清单匹配</el-menu-item>
        <el-menu-item v-if="menuVisible('price-list')" index="/workbench/price-list">价格清单</el-menu-item>
        <el-menu-item v-if="menuVisible('ingest-preview')" index="/workbench/ingest-preview">入库预览</el-menu-item>
        <el-menu-item v-if="menuVisible('ontology')" index="/workbench/ontology">物料本体</el-menu-item>
        <div v-if="anyVisible(['knowledge','videos','agents','app-workshop','notice-sites'])" class="nav-group">知识资产</div>
        <el-menu-item v-if="isAnalyst(state.user) && menuVisible('knowledge')" index="/knowledge">文档知识库</el-menu-item>
        <el-menu-item v-if="menuVisible('videos')" index="/videos">视频知识</el-menu-item>
        <el-menu-item v-if="menuVisible('agents')" index="/agents">数字员工</el-menu-item>
        <el-menu-item v-if="menuVisible('app-workshop')" index="/app-workshop">应用工坊</el-menu-item>
        <el-menu-item v-if="menuVisible('notice-sites')" index="/notice-sites">公开公示</el-menu-item>
        <template v-if="isAdmin(state.user)">
          <div class="nav-group">系统管理</div>
          <el-menu-item v-if="menuVisible('orgs')" index="/orgs">组织管理</el-menu-item>
          <el-menu-item v-if="menuVisible('users')" index="/users">用户管理</el-menu-item>
          <el-menu-item v-if="menuVisible('models')" index="/models">模型配置</el-menu-item>
          <el-menu-item v-if="menuVisible('flow-templates')" index="/flow-templates">流程模板</el-menu-item>
          <el-menu-item v-if="menuVisible('usage')" index="/usage">用量统计</el-menu-item>
          <el-menu-item v-if="menuVisible('branding')" index="/branding">品牌设置</el-menu-item>
          <el-menu-item index="/menu-admin">菜单管理</el-menu-item>
          <el-menu-item v-if="menuVisible('audit')" index="/audit">审计日志</el-menu-item>
        </template>
      </el-menu>
    </el-aside>

    <el-container class="content">
      <el-header class="header">
        <div class="page-title">{{ activeTitle }}</div>
        <div class="user">
          <template v-if="state.user">
            <span class="name">{{ state.user.displayName }}</span>
            <el-tag size="small" type="info">{{ roleLabel(state.user.role) }}</el-tag>
            <el-button link type="primary" @click="router.push('/entry?stay=1')">切换入口</el-button>
            <el-button link type="primary" :loading="loggingOut" @click="handleLogout">退出</el-button>
          </template>
        </div>
      </el-header>

      <el-main class="main">
        <!-- key 按路径强制重挂载，避免同组件多路由复用实例导致点击菜单内容不切换 -->
        <router-view :key="route.path" />
      </el-main>
    </el-container>
  </el-container>
</template>

<style scoped>
.layout {
  min-height: 100vh;
  background: #f5f6f8;
}

.sidebar {
  position: sticky;
  top: 0;
  height: 100vh;
  background: #fff;
  border-right: 1px solid #e2e7f0;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 56px;
  padding: 0 18px;
  border-bottom: 1px solid #e2e7f0;
  flex-shrink: 0;
}

.logo {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #0f1115;
  color: #fff;
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand-text b {
  font-size: 14px;
  letter-spacing: 0.2px;
  color: #0f1115;
}

.brand-text span {
  font-size: 11px;
  color: #81858c;
}

.nav {
  flex: 1;
  overflow-y: auto;
  border-right: none;
  padding: 12px 10px;
  --el-menu-bg-color: transparent;
  --el-menu-border-color: transparent;
  --el-menu-text-color: #61666b;
  --el-menu-hover-text-color: #0f1115;
  --el-menu-hover-bg-color: #f1f3f5;
  --el-menu-active-color: #0f1115;
}

.nav :deep(.el-menu-item) {
  height: 40px;
  line-height: 40px;
  font-size: 13.5px;
  border-radius: 10px;
  margin-bottom: 4px;
  padding: 0 12px !important;
}

.nav :deep(.el-menu-item) {
  cursor: pointer;
}

.nav :deep(.el-menu-item:hover) {
  background: #f7f8fa;
}

.nav :deep(.el-menu-item.is-active) {
  background: #e8ebef;
  font-weight: 700;
  color: #0f1115;
  box-shadow: inset 3px 0 0 #0f1115;
}

.nav-group { font-size:11px; font-weight:700; letter-spacing:.08em; color:#9aa0a8; padding:14px 12px 6px; }
.nav-group:first-child { padding-top:2px; }
.nav-sep {
  height: 1px;
  margin: 8px 8px 10px;
  background: #eef0f3;
}

.content {
  min-width: 0;
  flex-direction: column;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 56px;
  background: #fff;
  border-bottom: 1px solid #e2e7f0;
  padding: 0 24px;
  position: sticky;
  top: 0;
  z-index: 20;
  flex-shrink: 0;
}

.page-title {
  font-size: 14px;
  font-weight: 600;
  color: #0f1115;
  letter-spacing: 0.1px;
}

.user {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user .name {
  font-size: 13px;
  color: #3a3d42;
}

.user :deep(.el-tag) {
  border: 0;
  background: #f1f3f5;
  color: #61666b;
}

.user :deep(.el-button.is-link) {
  color: #61666b;
}

.user :deep(.el-button.is-link:hover) {
  color: #0f1115;
}

.main {
  padding: 24px;
  max-width: 1320px;
  width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}


@media (max-width: 760px) {
  .layout {
    flex-direction: column;
  }

  .sidebar {
    position: static;
    width: 100% !important;
    height: auto;
    border-right: none;
    border-bottom: 1px solid #e2e7f0;
  }

  .brand {
    height: 48px;
    padding: 0 14px;
  }

  .nav {
    display: flex;
    gap: 4px;
    padding: 8px 10px;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .nav :deep(.el-menu-item) {
    flex: 0 0 auto;
    margin-bottom: 0;
    padding: 0 10px !important;
  }

  .nav-group { font-size:11px; font-weight:700; letter-spacing:.08em; color:#9aa0a8; padding:14px 12px 6px; }
.nav-group:first-child { padding-top:2px; }
.nav-sep {
    display: none;
  }

  .header {
    padding: 0 14px;
  }

  .brand-text span,
  .user .name {
    display: none;
  }

  .main {
    padding: 14px;
  }
}
</style>
