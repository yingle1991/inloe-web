<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { isAdmin, isAnalyst, isReviewer } from './api'
import { loadBranding, loadUser, roleLabel, signOut, state } from './store'

const route = useRoute()
const router = useRouter()

const isLoginPage = computed(() => route.name === 'login')
const activeMenu = computed(() => {
  if (route.path.startsWith('/videos')) return '/videos'
  if (route.path.startsWith('/knowledge')) return '/knowledge'
  if (route.path.startsWith('/agents')) return '/agents'
  if (route.path.startsWith('/app-workshop')) return '/app-workshop'
  if (route.path.startsWith('/coverage')) return '/coverage'
  if (route.path.startsWith('/orgs')) return '/orgs'
  if (route.path.startsWith('/users')) return '/users'
  if (route.path.startsWith('/models')) return '/models'
  if (route.path.startsWith('/usage')) return '/usage'
  if (route.path.startsWith('/flow-templates')) return '/flow-templates'
  if (route.path.startsWith('/notice-sites')) return '/notice-sites'
  if (route.path.startsWith('/branding')) return '/branding'
  if (route.path.startsWith('/audit')) return '/audit'
  return '/checklists'
})

const MENU_TITLES = {
  '/checklists': '标注清单',
  '/coverage': '覆盖率看板',
  '/agents': '数字员工',
  '/app-workshop': '应用工坊',
  '/videos': '视频知识',
  '/knowledge': '知识库',
  '/orgs': '组织管理',
  '/users': '用户管理',
  '/models': '模型配置',
  '/usage': '用量统计',
  '/flow-templates': '流程模板',
  '/notice-sites': '公开公示网站',
  '/branding': '品牌设置',
  '/audit': '审计日志',
}
const activeTitle = computed(
  () => MENU_TITLES[activeMenu.value] || state.branding.brandName || 'INLOE',
)

onMounted(() => {
  loadBranding()
  if (!isLoginPage.value && !state.user) {
    loadUser().catch(() => {})
  }
})

async function handleLogout() {
  try {
    await signOut()
  } finally {
    ElMessage.success('已退出登录')
    router.replace('/login')
  }
}
</script>

<template>
  <router-view v-if="isLoginPage" />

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
        <el-menu-item v-if="isReviewer(state.user)" index="/checklists">标注清单</el-menu-item>
        <el-menu-item index="/coverage">覆盖率看板</el-menu-item>
        <el-menu-item index="/agents">数字员工</el-menu-item>
        <el-menu-item index="/app-workshop">应用工坊</el-menu-item>
        <el-menu-item index="/videos">视频知识</el-menu-item>
        <el-menu-item index="/notice-sites">公开公示</el-menu-item>
        <el-menu-item v-if="isAnalyst(state.user)" index="/knowledge">知识库</el-menu-item>
        <div v-if="isAdmin(state.user)" class="nav-sep" />
        <el-menu-item v-if="isAdmin(state.user)" index="/orgs">组织管理</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/users">用户管理</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/models">模型配置</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/usage">用量统计</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/flow-templates">流程模板</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/branding">品牌设置</el-menu-item>
        <el-menu-item v-if="isAdmin(state.user)" index="/audit">审计日志</el-menu-item>
      </el-menu>
    </el-aside>

    <el-container class="content">
      <el-header class="header">
        <div class="page-title">{{ activeTitle }}</div>
        <div class="user">
          <template v-if="state.user">
            <span class="name">{{ state.user.displayName }}</span>
            <el-tag size="small" type="info">{{ roleLabel(state.user.role) }}</el-tag>
            <el-button link type="primary" @click="handleLogout">退出</el-button>
          </template>
        </div>
      </el-header>

      <el-main class="main">
        <router-view />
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

.nav :deep(.el-menu-item:hover) {
  background: #f1f3f5;
}

.nav :deep(.el-menu-item.is-active) {
  background: #f1f3f5;
  font-weight: 600;
}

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
