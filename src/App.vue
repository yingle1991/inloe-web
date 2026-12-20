<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { isAnalyst, isReviewer } from './api'
import { loadUser, roleLabel, signOut, state } from './store'

const route = useRoute()
const router = useRouter()

const isLoginPage = computed(() => route.name === 'login')
const activeMenu = computed(() => {
  if (route.path.startsWith('/videos')) return '/videos'
  if (route.path.startsWith('/knowledge')) return '/knowledge'
  if (route.path.startsWith('/agents')) return '/agents'
  if (route.path.startsWith('/coverage')) return '/coverage'
  return '/checklists'
})

onMounted(() => {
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
    <el-header class="header">
      <div class="brand">
        <div class="logo">IN</div>
        <div class="brand-text">
          <b>INLOE</b>
          <span>招投标管理端</span>
        </div>
      </div>

      <el-menu :default-active="activeMenu" mode="horizontal" router class="nav" :ellipsis="false">
        <el-menu-item v-if="isReviewer(state.user)" index="/checklists">标注清单</el-menu-item>
        <el-menu-item index="/coverage">覆盖率看板</el-menu-item>
        <el-menu-item index="/agents">数字员工</el-menu-item>
        <el-menu-item index="/videos">视频知识</el-menu-item>
        <el-menu-item v-if="isAnalyst(state.user)" index="/knowledge">知识库</el-menu-item>
      </el-menu>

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
</template>

<style scoped>
.layout {
  min-height: 100%;
}

.header {
  display: flex;
  align-items: center;
  gap: 24px;
  height: 56px;
  background: #fff;
  border-bottom: 1px solid #e4e9f2;
  padding: 0 24px;
  position: sticky;
  top: 0;
  z-index: 20;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.logo {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(140deg, #4c86f5, #1238a6);
  color: #fff;
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.26);
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand-text b {
  font-size: 14px;
  letter-spacing: 0.4px;
}

.brand-text span {
  font-size: 11px;
  color: #64748b;
}

.nav {
  border-bottom: none;
  flex: 1;
  --el-menu-bg-color: transparent;
}

.user {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user .name {
  font-size: 13px;
}

.main {
  padding: 24px;
  max-width: 1320px;
  width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}

@media (max-width: 720px) {
  .header {
    gap: 12px;
    padding: 0 12px;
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
