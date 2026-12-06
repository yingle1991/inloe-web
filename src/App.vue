<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { isReviewer } from './api'
import { loadUser, roleLabel, signOut, state } from './store'

const route = useRoute()
const router = useRouter()

const isLoginPage = computed(() => route.name === 'login')
const activeMenu = computed(() => (route.path.startsWith('/coverage') ? '/coverage' : '/checklists'))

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
  background: #fff;
  border-bottom: 1px solid #e5e8ef;
  padding: 0 24px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.logo {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: #1f5eff;
  color: #fff;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand-text span {
  font-size: 12px;
  color: #8a94a6;
}

.nav {
  border-bottom: none;
  flex: 1;
}

.user {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user .name {
  font-size: 14px;
}

.main {
  padding: 24px;
  max-width: 1280px;
  width: 100%;
  margin: 0 auto;
}
</style>
